// One network, and everything the scripts do on it: read, simulate, sign with keys in memory,
// send, and wait until the network has decided. Used by the testnet scripts and, with the same
// code, by scripts/mainnet.
//
// Every transaction is simulated first and has a cap on what it may cost. A transaction counts
// as done only when it can be read back from the ledger.

import { createHash, randomBytes } from "node:crypto";
import { stellar } from "./stellar.mjs";

const {
  Account,
  Address,
  Contract,
  Horizon,
  Operation,
  SorobanDataBuilder,
  TransactionBuilder,
  authorizeEntry,
  inspectAuthEntry,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} = stellar;

/** What is offered for a place in a ledger, per operation: 0.001 XLM, far above the minimum. */
export const INCLUSION_FEE = "10000";
/** Extra room in what a contract call may cost. What is not used comes back. */
const MARGIN = 1.15;
/**
 * The same for putting code on the ledger. That is the one expensive thing here, nearly all of it
 * is rent, and the price of rent hardly moves from one ledger to the next.
 */
export const UPLOAD_MARGIN = 1.05;
/** How long an approval by somebody other than the sender can be used, in ledgers (5 minutes). */
const APPROVAL_LEDGERS = 60;
const SEND_ATTEMPTS = 5;
/** The longest an entry can be stored: 180 days of 5 seconds per ledger, on both networks. */
const LONGEST_LEDGERS = 3_110_400 - 1;

export const XLM = (stroops) => Number(stroops) / 1e7;
export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** `hash` is set when a ledger took the transaction and the call in it failed. */
export class LedgerError extends Error {
  constructor(message, hash = null) {
    super(message);
    this.hash = hash;
  }
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Values as contracts take them. */
export const args = {
  none: () => xdr.ScVal.scvVoid(),
  bool: (b) => xdr.ScVal.scvBool(b),
  bytes: (b) => nativeToScVal(Buffer.from(b), { type: "bytes" }),
  hex: (h) => nativeToScVal(Buffer.from(h, "hex"), { type: "bytes" }),
  text: (s) => nativeToScVal(s, { type: "string" }),
  symbol: (s) => nativeToScVal(s, { type: "symbol" }),
  u32: (n) => nativeToScVal(n, { type: "u32" }),
  u64: (n) => nativeToScVal(BigInt(n), { type: "u64" }),
  i128: (n) => nativeToScVal(BigInt(n), { type: "i128" }),
  address: (a) => new Address(a).toScVal(),
  list: (values) => xdr.ScVal.scvVec(values),
  addresses: (list) => xdr.ScVal.scvVec(list.map((a) => new Address(a).toScVal())),
  /** A struct: the contract expects its fields in alphabetical order. */
  struct: (fields) =>
    xdr.ScVal.scvMap(
      Object.keys(fields)
        .sort()
        .map((name) => new xdr.ScMapEntry({ key: args.symbol(name), val: fields[name] })),
    ),
};

/** A call to a contract, as an operation. */
export const call = (contractId, name, values) => new Contract(contractId).call(name, ...values);

/**
 * `network`: `{ name, passphrase, rpcUrls, horizonUrl }`. The first RPC address is used for
 * everything.
 */
export function ledgerOf(network) {
  const server = new rpc.Server(network.rpcUrls[0]);
  const horizon = new Horizon.Server(network.horizonUrl);

  /** Refuses to go on when the server speaks for another network than the one that is meant. */
  async function checkNetwork() {
    const { passphrase } = await server.getNetwork();
    if (passphrase !== network.passphrase) {
      throw new LedgerError(`${network.rpcUrls[0]} is not on ${network.name}. Stopped.`);
    }
  }

  /** What an account has of XLM, or of `asset` ({ code, issuer }). Null without the account. */
  async function balance(address, asset = { issuer: null }) {
    try {
      const account = await horizon.loadAccount(address);
      const line = account.balances.find((b) =>
        asset.issuer === null
          ? b.asset_type === "native"
          : b.asset_code === asset.code && b.asset_issuer === asset.issuer,
      );
      return line ? Number(line.balance) : 0;
    } catch (err) {
      if (err?.response?.status === 404) return null;
      throw err;
    }
  }

  function build(account, operations, seconds = 180) {
    const builder = new TransactionBuilder(account, {
      fee: INCLUSION_FEE,
      networkPassphrase: network.passphrase,
    });
    for (const operation of operations) builder.addOperation(operation);
    return builder.setTimeout(seconds).build();
  }

  /**
   * Runs a transaction without sending it. "record_allow_nonroot" lists who has to approve what,
   * approvals further down the call included (a link is approved by the attester as well);
   * "enforce" checks the approvals that are in it.
   */
  async function simulate(tx, mode = "record_allow_nonroot") {
    const sim = await server.simulateTransaction(tx, undefined, mode);
    if (sim.error || !sim.transactionData) {
      const why = String(sim.error ?? "no answer").split("\n")[0];
      throw new LedgerError(`the network refused it: ${why}`);
    }
    return sim;
  }

  /** Signs what each of `signers` has to approve. The sender approves by sending. */
  async function approved(entries, signers) {
    const until = (await server.getLatestLedger()).sequence + APPROVAL_LEDGERS;
    return Promise.all(
      entries.map((entry) => {
        const { address } = inspectAuthEntry(entry);
        if (!address) return entry;
        const signer = signers.find((key) => key.publicKey() === address);
        if (!signer) throw new LedgerError(`${address} has to approve this too.`);
        return authorizeEntry(entry, signer, until, network.passphrase);
      }),
    );
  }

  /** Simulates one contract operation and returns it ready to sign, with room in its fee. */
  async function prepare(account, operation, { signers = [], seconds, margin = MARGIN } = {}) {
    const from = () => new Account(account.accountId(), account.sequenceNumber());
    let tx = build(from(), [operation], seconds);
    let sim = await simulate(tx);
    if (signers.length > 0) {
      const auth = await approved(sim.result?.auth ?? [], signers);
      const { func } = tx.operations[0];
      tx = build(from(), [Operation.invokeHostFunction({ func, auth })], seconds);
      // Once more with the signatures in place: checking them costs something too.
      sim = await simulate(tx, "enforce");
    }
    const resource = Math.ceil(Number(sim.minResourceFee) * margin);
    const data = new SorobanDataBuilder(sim.transactionData.build()).setResourceFee(resource);
    const assembled = rpc.assembleTransaction(tx, sim).setSorobanData(data.build()).build();
    return { tx: assembled, resource };
  }

  /**
   * What the network would ask for an operation at most, in XLM. Nothing is signed, and the
   * account does not have to exist yet: the sequence number does not matter in a simulation.
   */
  async function cost(source, operation, margin) {
    const { resource } = await prepare(new Account(source, "0"), operation, { margin });
    return XLM(resource) + XLM(INCLUSION_FEE);
  }

  /**
   * One signed transaction, ready to be sent now or later. `cap` is the most it may cost, in
   * XLM. Options: `signers`, the keys of others who have to approve the call; `seconds`, how
   * long it can be sent; `margin`, the extra room in its fee.
   */
  async function sign(source, operations, cap, options = {}) {
    const soroban = operations.length === 1 && operations[0].body.type === "invokeHostFunction";
    const account = await server.getAccount(source.publicKey());
    const tx = soroban
      ? (await prepare(account, operations[0], options)).tx
      : build(account, operations, options.seconds);
    const fee = XLM(tx.fee);
    if (fee > cap) throw new LedgerError(`it would cost ${fee.toFixed(3)} XLM, over ${cap}.`);
    tx.sign(source);
    return tx;
  }

  /**
   * Hands a signed transaction over and waits until a ledger has decided. Returns its hash and
   * what the call returned. Sending the same one twice is safe: a ledger takes it once.
   */
  async function submit(tx) {
    const hash = Buffer.from(tx.hash()).toString("hex");
    // True once an answer was lost on its way back: the transaction may have arrived all the same.
    let maybeThere = false;
    let refused = null;
    for (let attempt = 1, sent = false; attempt <= SEND_ATTEMPTS && !sent; attempt++) {
      const answer = await server.sendTransaction(tx).catch(() => {
        maybeThere = true;
        return null;
      });
      const { status, errorResult } = answer ?? {};
      if (status === "ERROR") {
        refused = errorResult?.result?.type ?? null;
        // After a lost answer a refusal can also mean "taken already": its sequence number is
        // used up by then. Only the ledger can tell, and it is asked below.
        if (maybeThere) break;
        const why = refused ?? "no reason given";
        throw new LedgerError(`the network did not take the transaction (${why}).`);
      }
      sent = status === "PENDING" || status === "DUPLICATE";
      if (!sent) await pause(1_000 * attempt);
    }
    const why = refused ? ` The network refused it when it was sent again (${refused}).` : "";
    const end = Number(tx.timeBounds.maxTime);
    for (;;) {
      await pause(700);
      const seen = await server.getTransaction(hash).catch(() => null);
      if (seen?.status === "SUCCESS") {
        await settled(seen.ledger);
        return { hash, value: seen.returnValue ? scValToNative(seen.returnValue) : null };
      }
      if (seen?.status === "FAILED") {
        await settled(seen.ledger);
        throw new LedgerError("the call failed on the ledger.", hash);
      }
      // A ledger closed after the last moment the transaction could be taken, and it is not in.
      if (seen && Number(seen.latestLedgerCloseTime ?? 0) > end) {
        throw new LedgerError(`no ledger took the transaction ${hash}.${why}`);
      }
      if (Date.now() / 1000 > end + 30) {
        throw new LedgerError(
          `the network could not be asked whether a ledger took the transaction ${hash}. ` +
            "Look it up before you run this again.",
        );
      }
    }
  }

  /**
   * Why a contract would refuse this transaction now: the number of its error, or null when it
   * would not. A ledger says only that a call failed, so a script that expects one asks this too.
   */
  async function refusalOf(tx) {
    const { error } = await server.simulateTransaction(tx);
    const code = /Error\(Contract, #(\d+)\)/.exec(error ?? "")?.[1];
    return code ? Number(code) : null;
  }

  /** Signs and sends in one go. See `sign` for the arguments. */
  const send = async (source, operations, cap, options) =>
    submit(await sign(source, operations, cap, options));

  /**
   * Waits until the RPC address answers from after ledger `at`. Public servers are several
   * machines behind one name; one that is a ledger behind would still answer from before it,
   * and the next step would fail for no good reason.
   */
  async function settled(at) {
    let inARow = 0;
    for (let i = 0; i < 60 && inARow < 3; i++) {
      const latest = (await server.getLatestLedger().catch(() => null))?.sequence ?? 0;
      inARow = latest >= at ? inARow + 1 : 0;
      if (inARow < 3) await pause(300);
    }
  }

  /** What a contract answers, without a key or a fee. Throws LedgerError when it refuses. */
  async function read(contractId, name, values = []) {
    const nobody = new Account(Address.account(Buffer.alloc(32)).toString(), "0");
    const sim = await simulate(build(nobody, [call(contractId, name, values)]));
    return sim.result?.retval ? scValToNative(sim.result.retval) : null;
  }

  const codeKey = (hash) =>
    xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(hash, "hex") }));

  /** Whether the ledger already keeps this code, so uploading it again is not needed. */
  async function hasCode(hash) {
    return (await server.getLedgerEntries(codeKey(hash))).entries.length > 0;
  }

  async function upload(bank, wasm, cap) {
    const operation = Operation.uploadContractWasm({ wasm });
    const { hash } = await send(bank, [operation], cap, { margin: UPLOAD_MARGIN });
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
    const { hash, value: id } = await send(bank, [operation], cap);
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

  /** Pays the rent of a contract and its code for as long as the network allows. */
  async function extend(payer, contractId, cap) {
    const { hash: code } = await codeOf(contractId);
    const data = new SorobanDataBuilder()
      .setReadOnly([new Contract(contractId).getFootprint(), codeKey(code)])
      .build();
    const account = await server.getAccount(payer.publicKey());
    const tx = new TransactionBuilder(account, {
      fee: INCLUSION_FEE,
      networkPassphrase: network.passphrase,
    })
      .addOperation(Operation.extendFootprintTtl({ extendTo: LONGEST_LEDGERS }))
      .setSorobanData(data)
      .setTimeout(180)
      .build();
    const prepared = await server.prepareTransaction(tx);
    if (XLM(prepared.fee) > cap) throw new LedgerError(`it would cost over ${cap} XLM.`);
    prepared.sign(payer);
    return submit(prepared);
  }

  return {
    server,
    horizon,
    extend,
    checkNetwork,
    balance,
    cost,
    sign,
    submit,
    refusalOf,
    send,
    read,
    upload,
    create,
    codeOf,
    hasCode,
  };
}
