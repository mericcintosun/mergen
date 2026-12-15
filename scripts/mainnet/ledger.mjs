// Sending transactions for scripts/mainnet: every one is simulated first, capped, signed with a
// key in memory, followed until the network has decided, and read back from the ledger.

import { createHash, randomBytes } from "node:crypto";
import { stellar } from "../lib/stellar.mjs";

const {
  Account,
  Address,
  BASE_FEE,
  Contract,
  Horizon,
  Operation,
  SorobanDataBuilder,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} = stellar;

/** What is offered for a place in a ledger, per operation: 0.001 XLM, far above the minimum. */
const INCLUSION_FEE = "10000";
/** Extra room in what a contract call may cost. What is not used comes back. */
const MARGIN = 1.15;
export const XLM = (stroops) => Number(stroops) / 1e7;
export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

export class LedgerError extends Error {}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function ledgerOf(profile, sdk) {
  const server = new rpc.Server(profile.rpcUrls[0]);
  const horizon = new Horizon.Server(profile.horizonUrl);

  /** Refuses to go on when the server speaks for another network than the one that is meant. */
  async function checkNetwork() {
    const { passphrase } = await server.getNetwork();
    if (passphrase !== profile.passphrase) {
      throw new LedgerError(`${profile.rpcUrls[0]} is not on ${profile.name}. Stopped.`);
    }
  }

  /** The account's spendable XLM, or null when it does not exist. */
  async function balance(address) {
    try {
      const account = await horizon.loadAccount(address);
      const native = account.balances.find((b) => b.asset_type === "native");
      return native ? Number(native.balance) : 0;
    } catch (err) {
      if (err?.response?.status === 404) return null;
      throw err;
    }
  }

  function build(account, operations, seconds = 180) {
    const builder = new TransactionBuilder(account, {
      fee: INCLUSION_FEE,
      networkPassphrase: profile.passphrase,
    });
    for (const operation of operations) builder.addOperation(operation);
    return builder.setTimeout(seconds).build();
  }

  /** Simulates one contract operation and returns it ready to sign, with room in its fee. */
  async function prepare(account, operation) {
    const tx = build(account, [operation]);
    const sim = await server.simulateTransaction(tx);
    if (sim.error || !sim.transactionData) {
      const why = String(sim.error ?? "no answer").split("\n")[0];
      throw new LedgerError(`the network refused it: ${why}`);
    }
    const resource = Math.ceil(Number(sim.minResourceFee) * MARGIN);
    const data = new SorobanDataBuilder(sim.transactionData.build()).setResourceFee(resource);
    const assembled = rpc.assembleTransaction(tx, sim).setSorobanData(data.build()).build();
    return { tx: assembled, resource };
  }

  /**
   * What the network would ask for an operation, in XLM. Nothing is signed, and the account
   * does not have to exist yet: the sequence number does not matter in a simulation.
   */
  async function cost(source, operation) {
    const { resource } = await prepare(new Account(source, "0"), operation);
    return XLM(resource) + XLM(INCLUSION_FEE);
  }

  /** Sends one transaction and waits. `cap` is the most it may cost, in XLM. Returns its hash. */
  async function send(source, operations, cap) {
    const soroban = operations.length === 1 && operations[0].body.type === "invokeHostFunction";
    const account = await server.getAccount(source.publicKey());
    const tx = soroban ? (await prepare(account, operations[0])).tx : build(account, operations);
    const fee = XLM(tx.fee);
    if (fee > cap) throw new LedgerError(`it would cost ${fee.toFixed(3)} XLM, over ${cap}.`);
    tx.sign(source);
    const { hash } = await sdk.submitSigned(profile.rpcUrls[0], tx);
    await settled(hash);
    return hash;
  }

  /**
   * Waits until the RPC address answers from after a transaction. Public servers are several
   * machines behind one name; one that is a ledger behind would still answer from before it,
   * and the next step would fail for no good reason.
   */
  async function settled(hash) {
    let at = null;
    for (let i = 0; i < 30 && at === null; i++) {
      at = (await server.getTransaction(hash).catch(() => null))?.ledger ?? null;
      if (at === null) await pause(1_000);
    }
    let inARow = 0;
    for (let i = 0; i < 60 && inARow < 3; i++) {
      const latest = (await server.getLatestLedger().catch(() => null))?.sequence ?? 0;
      inARow = at !== null && latest > at ? inARow + 1 : 0;
      if (inARow < 3) await pause(600);
    }
  }

  const codeKey = (hash) =>
    xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(hash, "hex") }));

  /** Whether the ledger already keeps this code, so uploading it again is not needed. */
  async function hasCode(hash) {
    return (await server.getLedgerEntries(codeKey(hash))).entries.length > 0;
  }

  async function upload(bank, wasm, cap) {
    const hash = await send(bank, [Operation.uploadContractWasm({ wasm })], cap);
    if (!(await hasCode(sha256(wasm)))) throw new LedgerError("the code is not on the ledger yet.");
    return hash;
  }

  /** Creates a contract from code on the ledger and returns its address and transaction. */
  async function create(bank, wasmHash, constructorArgs, cap) {
    const operation = Operation.createCustomContract({
      address: new Address(bank.publicKey()),
      wasmHash: Buffer.from(wasmHash, "hex"),
      constructorArgs,
      salt: randomBytes(32),
    });
    const hash = await send(bank, [operation], cap);
    const seen = await server.getTransaction(hash);
    const id = seen.returnValue ? scValToNative(seen.returnValue) : null;
    if (typeof id !== "string")
      throw new LedgerError("the new contract's address did not come back.");
    return { id, hash };
  }

  /** The SHA-256 of the code a contract on the ledger runs, and until which ledger it is kept. */
  async function codeOf(contractId) {
    const footprint = new Contract(contractId).getFootprint();
    const instance = (await server.getLedgerEntries(footprint)).entries[0];
    if (!instance) return null;
    const { wasmHash } = instance.val.contractData.val.instance.executable;
    const hash = Buffer.from(wasmHash.toBytes()).toString("hex");
    const code = (await server.getLedgerEntries(codeKey(hash))).entries[0];
    return {
      hash,
      untilLedger: Math.min(instance.liveUntilLedgerSeq, code?.liveUntilLedgerSeq ?? 0),
    };
  }

  const args = {
    none: () => xdr.ScVal.scvVoid(),
    bytes: (b) => nativeToScVal(Buffer.from(b), { type: "bytes" }),
    u32: (n) => nativeToScVal(n, { type: "u32" }),
    address: (a) => new Address(a).toScVal(),
    addresses: (list) => xdr.ScVal.scvVec(list.map((a) => new Address(a).toScVal())),
  };

  return {
    server,
    horizon,
    checkNetwork,
    balance,
    cost,
    send,
    settled,
    upload,
    create,
    codeOf,
    hasCode,
    args,
  };
}

export { BASE_FEE, Operation };
