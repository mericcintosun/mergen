/**
 * A stand-in for Stellar's RPC server, for the tests of smart wallets. Tests only. It holds
 * smart wallets the way the network does, creates one when asked to, and answers the questions
 * this package asks. Everything else is an error.
 */
import {
  Address,
  Networks,
  Operation,
  TransactionBuilder,
  hash,
  inspectAuthEntry,
  nativeToScVal,
  xdr,
  type Transaction,
} from "@stellar/stellar-sdk";
import { fromBase64Url } from "./bytes";

export interface FakeWallet {
  code: string;
  rules: number;
  /** As the contract tells it: kind, verifier, and the public key followed by the passkey's id. */
  signers: [string, string, Uint8Array][];
  policies: string[];
}

export class FakeChain {
  readonly wallets = new Map<string, FakeWallet>();
  /** What was asked, in order. */
  readonly asked: string[] = [];
  offline = false;

  /** What goes in the place of the global fetch. */
  readonly fetch = async (_url: unknown, init?: RequestInit): Promise<Response> => {
    if (this.offline) throw new TypeError("no connection");
    const { id, method, params } = JSON.parse(String(init?.body)) as {
      id: number;
      method: string;
      params: Record<string, unknown>;
    };
    this.asked.push(method);
    const result = this.answer(method, params);
    return new Response(JSON.stringify({ jsonrpc: "2.0", id, result }), {
      headers: { "Content-Type": "application/json" },
    });
  };

  private answer(method: string, params: Record<string, unknown>): unknown {
    if (method === "getLedgerEntries") return this.entries(params.keys as string[]);
    if (method === "simulateTransaction") return this.simulated(String(params.transaction));
    throw new Error(`the tests do not expect ${method}`);
  }

  private entries(keys: string[]): unknown {
    const entries = keys.flatMap((key) => {
      const ledgerKey = xdr.LedgerKey.fromXdr(key, "base64");
      if (ledgerKey.type !== "contractData") return [];
      const address = Address.fromScAddress(ledgerKey.contractData.contract).toString();
      const wallet = this.wallets.get(address);
      if (!wallet) return [];
      const instance = new xdr.ScContractInstance({
        executable: xdr.ContractExecutable.contractExecutableWasm(hexBytes(wallet.code)),
        storage: [],
      });
      const data = new xdr.ContractDataEntry({
        ext: xdr.ExtensionPoint.fromXdr("AAAAAA==", "base64"),
        contract: ledgerKey.contractData.contract,
        key: ledgerKey.contractData.key,
        durability: ledgerKey.contractData.durability,
        val: xdr.ScVal.scvContractInstance(instance),
      });
      const entry = xdr.LedgerEntryData.contractData(data).toXdr("base64");
      return [{ key, xdr: entry, lastModifiedLedgerSeq: 1, liveUntilLedgerSeq: 9999 }];
    });
    return { entries, latestLedger: 1000 };
  }

  private simulated(envelope: string): unknown {
    const tx = TransactionBuilder.fromXdr(envelope, Networks.TESTNET) as Transaction;
    const [operation] = tx.operations;
    if (operation?.type !== "invokeHostFunction") throw new Error("not a contract call");
    const { func } = operation;
    if (func.type !== "hostFunctionTypeInvokeContract") throw new Error("not expected");
    const { contractAddress, functionName } = func.invokeContract;
    const wallet = this.wallets.get(Address.fromScAddress(contractAddress).toString());
    if (!wallet) return { error: "no such contract", latestLedger: 1000, events: [] };
    const name = functionName.toString();
    if (name === "get_context_rules_count") {
      return value(nativeToScVal(wallet.rules, { type: "u32" }));
    }
    const signers = wallet.signers.map(([kind, verifier, data]) =>
      xdr.ScVal.scvVec([
        xdr.ScVal.scvSymbol(kind),
        new Address(verifier).toScVal(),
        xdr.ScVal.scvBytes(data),
      ]),
    );
    const field = (key: string, val: xdr.ScVal) =>
      new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val });
    return value(
      xdr.ScVal.scvMap([
        field("id", nativeToScVal(0, { type: "u32" })),
        field("policies", xdr.ScVal.scvVec(wallet.policies.map((p) => new Address(p).toScVal()))),
        field("signers", xdr.ScVal.scvVec(signers)),
        field("valid_until", xdr.ScVal.scvVoid()),
      ]),
    );
  }

  /** Does what the network does with the call that creates a wallet: what `send` is given. */
  readonly run = async (creation: xdr.Operation): Promise<void> => {
    const operation = Operation.fromXDRObject(creation);
    if (operation.type !== "invokeHostFunction") throw new Error("not a contract call");
    const { func, auth } = operation;
    if (func.type !== "hostFunctionTypeCreateContractV2" || auth?.length !== 1) {
      throw new Error("not a creation");
    }
    if (inspectAuthEntry(auth[0]!).signed !== true) throw new Error("nobody signed the creation");
    const { contractIdPreimage, constructorArgs, executable } = func.createContractV2;
    const preimage = xdr.HashIdPreimage.envelopeTypeContractId(
      new xdr.HashIdPreimageContractId({ networkId: hash(Networks.TESTNET), contractIdPreimage }),
    );
    const address = Address.contract(hash(preimage.toXdr())).toString();
    const [signers] = constructorArgs;
    if (signers?.type !== "scvVec" || executable.type !== "contractExecutableWasm") {
      throw new Error("not a wallet");
    }
    this.wallets.set(address, {
      code: xdr.encodeBytes(executable.wasmHash.toBytes(), "hex"),
      rules: 1,
      signers: (signers.vec ?? []).map(signerOf),
      policies: [],
    });
  };
}

function signerOf(signer: xdr.ScVal): [string, string, Uint8Array] {
  if (signer.type !== "scvVec") throw new Error("not a signer");
  const [kind, verifier, data] = signer.vec ?? [];
  if (kind?.type !== "scvSymbol" || !verifier || data?.type !== "scvBytes") {
    throw new Error("not a passkey");
  }
  return [
    kind.sym.toString(),
    Address.fromScVal(verifier).toString(),
    new Uint8Array(data.bytes.toBytes()),
  ];
}

const value = (answer: xdr.ScVal) => ({
  latestLedger: 1000,
  minResourceFee: "100",
  transactionData: new xdr.SorobanTransactionData({
    ext: xdr.SorobanTransactionDataExt.fromXdr("AAAAAA==", "base64"),
    resourceFee: 100n,
    resources: new xdr.SorobanResources({
      footprint: new xdr.LedgerFootprint({ readOnly: [], readWrite: [] }),
      instructions: 1,
      diskReadBytes: 1,
      writeBytes: 1,
    }),
  }).toXdr("base64"),
  results: [{ auth: [], xdr: answer.toXdr("base64") }],
  events: [],
});

const hexBytes = (hex: string) =>
  Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));

/** Key data as a smart wallet stores it: the public key, and after it the passkey's id. */
export const keyData = (publicKey: Uint8Array, credentialId: string) =>
  new Uint8Array([...publicKey, ...fromBase64Url(credentialId)]);
