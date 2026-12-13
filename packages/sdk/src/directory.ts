import { bytesToHex, hexToBytes, isIdentifier, type RecordView } from "@mergen/core";
import {
  Account,
  Address,
  BASE_FEE,
  Contract,
  Keypair,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
  authorizeInvocation,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
  type Transaction,
} from "@stellar/stellar-sdk";
import { getFetch, isObject, requestJson } from "./http";

/**
 * Client for the Mergen directory contract (contracts/directory) on Stellar testnet.
 *
 * The directory holds one public record per (identifier, attester): "this attester says the
 * number behind this identifier belongs to this address". It never holds a phone number.
 *
 * Reading needs no key and no account: a read is a simulated call. Writing is done by the
 * owner: the owner's wallet sends the transaction and pays the fee, and the attester only
 * signs a voucher (a Soroban authorization entry) for one exact `register` call. Unlinking
 * needs nobody but the owner.
 *
 * Testnet only: every transaction here is built with the testnet passphrase.
 */

/** Where the directory lives and whose records the reader trusts. */
export type DirectoryConfig = {
  /** Soroban RPC URL (testnet). */
  rpcUrl: string;
  /** The directory contract (C...). */
  contractId: string;
  /** The attester whose records are read (G...). */
  attester: string;
  fetch?: typeof fetch;
};

/** The directory an app writes to and reads from: `DirectoryConfig` without the test hook. */
export type DirectoryTarget = Pick<DirectoryConfig, "rpcUrl" | "contractId" | "attester">;

/** A record as the contract stores it. Times are unix seconds. */
export type DirectoryRecord = {
  owner: string;
  ownerSince: number;
  verifiedAt: number;
  expiresAt: number;
  keyVersion: number;
  discoverable: boolean;
};

export type DirectoryRead =
  | { status: "found"; attester: string; record: DirectoryRecord }
  | { status: "none" | "conflict" }
  /** The record is still stored but stopped resolving at `expiredAt` (unix seconds). */
  | { status: "expired"; expiredAt: number }
  | { status: "unavailable" };

/**
 * The attester's signed permission for one `register` call. `authEntry` is a base64
 * SorobanAuthorizationEntry signed by the attester; the other fields say what it is for, so
 * the owner can check it before using it.
 */
export type RegisterVoucher = {
  contractId: string;
  attester: string;
  /** 64 lowercase hex characters. */
  identifier: string;
  owner: string;
  /** Unix seconds. */
  expiresAt: number;
  /** Unix seconds. */
  issuedAt: number;
  authEntry: string;
};

/** Signs a transaction: a key held in memory, or a wallet that asks its owner. */
export type TransactionSigner = (tx: Transaction) => Transaction | Promise<Transaction>;

export type DirectoryErrorReason =
  | "bad_voucher"
  | "taken"
  | "not_found"
  | "expired"
  | "not_authorized"
  /** The record now points to someone other than the recipient the payer confirmed. */
  | "recipient_changed"
  /** The number changed hands less than 7 days ago and the payer has not accepted that. */
  | "new_owner"
  | "rejected"
  | "failed"
  | "timeout"
  | "unavailable";

/** A directory write did not go through. `reason` is safe to branch on; nothing was changed unless it is "timeout". */
export class DirectoryError extends Error {
  override readonly name = "DirectoryError";
  readonly reason: DirectoryErrorReason;
  /** The contract's own error code, when the contract refused the call. */
  readonly code: number | null;
  constructor(reason: DirectoryErrorReason, code: number | null = null) {
    super(`Directory call failed: ${reason}${code === null ? "" : ` (#${code})`}`);
    this.reason = reason;
    this.code = code;
  }
}

/** The contract's error numbers (contracts/directory/src/lib.rs). */
const ERR_NOT_FOUND = 100;
const ERR_EXPIRED = 101;
const ERR_CONFLICT = 102;
const ERR_NOT_AUTHORIZED = 107;
const ERR_RECORD_TAKEN = 108;
/** The pay contract's own error numbers (contracts/pay/src/lib.rs). */
const ERR_RECIPIENT_MISMATCH = 122;
const ERR_NEW_OWNER_NOT_ACCEPTED = 123;

const POLL_INTERVAL_MS = 1000;
const POLL_ATTEMPTS = 45;
const TX_TIMEOUT_SECONDS = 90;

/** The contract error number inside an RPC error text, for example "Error(Contract, #100)". */
export function contractErrorCode(text: unknown): number | null {
  if (typeof text !== "string") return null;
  const match = /Error\(Contract, #(\d+)\)/.exec(text);
  return match ? Number(match[1]) : null;
}

function identifierScVal(identifier: string): xdr.ScVal {
  if (!isIdentifier(identifier)) throw new DirectoryError("bad_voucher");
  return nativeToScVal(hexToBytes(identifier), { type: "bytes" });
}

function addressScVal(address: string): xdr.ScVal {
  return new Address(address).toScVal();
}

function u64ScVal(value: number): xdr.ScVal {
  return nativeToScVal(BigInt(value), { type: "u64" });
}

/** The exact arguments of `register`, in the contract's order. Shared by the attester and by tests. */
export function registerArgs(v: {
  attester: string;
  identifier: string;
  owner: string;
  expiresAt: number;
  issuedAt: number;
}): xdr.ScVal[] {
  return [
    addressScVal(v.attester),
    identifierScVal(v.identifier),
    addressScVal(v.owner),
    xdr.ScVal.scvVoid(), // muxed_id: none
    xdr.ScVal.scvBool(true), // discoverable
    u64ScVal(v.expiresAt),
    u64ScVal(v.issuedAt),
  ];
}

/** The `register` call an attester signs for, as an invocation with no nested calls. */
export function registerInvocation(v: {
  contractId: string;
  attester: string;
  identifier: string;
  owner: string;
  expiresAt: number;
  issuedAt: number;
}): xdr.SorobanAuthorizedInvocation {
  return new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({
        contractAddress: new Address(v.contractId).toScAddress(),
        functionName: "register",
        args: registerArgs(v),
      }),
    ),
    subInvocations: [],
  });
}

/** The number of the newest closed ledger. Throws DirectoryError("unavailable"). */
export async function latestLedger(cfg: {
  rpcUrl: string;
  fetch?: DirectoryConfig["fetch"];
}): Promise<number> {
  const res = await requestJson(getFetch(cfg.fetch), cfg.rpcUrl, {
    method: "POST",
    body: { jsonrpc: "2.0", id: 1, method: "getLatestLedger" },
  });
  const result = res && res.status === 200 && isObject(res.body) ? res.body.result : null;
  const sequence = isObject(result) ? result.sequence : null;
  if (typeof sequence !== "number" || !Number.isInteger(sequence) || sequence <= 0) {
    throw new DirectoryError("unavailable");
  }
  return sequence;
}

/**
 * The attester's side of a link: signs for one exact `register` call and nothing else. Runs
 * where the attester's key lives (the attester service, or a script). The voucher carries no
 * key, so it is safe to hand to the owner, and Stellar refuses it after `validUntilLedger`.
 */
export async function signRegisterVoucher(opts: {
  attesterSecret: string;
  contractId: string;
  identifier: string;
  owner: string;
  expiresAt: number;
  issuedAt: number;
  /** The last ledger at which Stellar accepts this signature. */
  validUntilLedger: number;
  /** Bind the signature to the attester's own address (CAP-71). On unless set to false. */
  addressBound?: boolean;
}): Promise<RegisterVoucher> {
  const signer = Keypair.fromSecret(opts.attesterSecret);
  const fields = {
    contractId: opts.contractId,
    attester: signer.publicKey(),
    identifier: opts.identifier,
    owner: opts.owner,
    expiresAt: opts.expiresAt,
    issuedAt: opts.issuedAt,
  };
  const entry = await authorizeInvocation({
    signer,
    validUntilLedgerSeq: opts.validUntilLedger,
    invocation: registerInvocation(fields),
    networkPassphrase: Networks.TESTNET,
    authV2: opts.addressBound ?? true,
  });
  return { ...fields, authEntry: entry.toXdr("base64") };
}

const iso = (unixSeconds: number) => new Date(unixSeconds * 1000).toISOString();

/** A contract record in the shape lookups return everywhere else in the SDK. */
export function toRecordView(identifier: string, record: DirectoryRecord): RecordView {
  return {
    identifier,
    owner: record.owner,
    source: "demo",
    claimedAt: iso(record.verifiedAt),
    ownerSince: iso(record.ownerSince),
    expiresAt: iso(record.expiresAt),
    store: "stellar",
    identifierMode: "bls-test-key",
  };
}

function toNumber(value: unknown): number | null {
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "number" && Number.isFinite(value)) return value;
  return null;
}

function parseRecord(value: unknown): DirectoryRecord | null {
  if (!isObject(value)) return null;
  const owner = value.owner;
  const ownerSince = toNumber(value.owner_since);
  const verifiedAt = toNumber(value.verified_at);
  const expiresAt = toNumber(value.expires_at);
  const keyVersion = toNumber(value.key_version);
  if (typeof owner !== "string" || !StrKey.isValidEd25519PublicKey(owner)) return null;
  if (ownerSince === null || verifiedAt === null || expiresAt === null || keyVersion === null) {
    return null;
  }
  return {
    owner,
    ownerSince,
    verifiedAt,
    expiresAt,
    keyVersion,
    discoverable: value.discoverable === true,
  };
}

/**
 * Reads the live record for an identifier. One simulated `resolve` call: no key, no fee, and
 * nothing is written. Never throws for network or service errors ("unavailable").
 *
 * Only records whose owner is a G address are returned: a wallet cannot send a plain payment
 * to anything else.
 */
export async function readDirectory(
  identifier: string,
  cfg: DirectoryConfig,
): Promise<DirectoryRead> {
  if (!isIdentifier(identifier)) return { status: "none" };
  const answer = await simulate(cfg, "resolve", [
    identifierScVal(identifier),
    xdr.ScVal.scvVec([addressScVal(cfg.attester)]),
    u64ScVal(0),
  ]);
  if (answer.kind === "unavailable") return { status: "unavailable" };

  if (answer.kind === "refused") {
    switch (answer.code) {
      case ERR_NOT_FOUND:
        return { status: "none" };
      case ERR_CONFLICT:
        return { status: "conflict" };
      case ERR_EXPIRED: {
        // `resolve` only says "expired". `get` returns the stored record with its end time.
        const stored = await simulate(cfg, "get", [
          identifierScVal(identifier),
          addressScVal(cfg.attester),
        ]);
        const record = stored.kind === "value" ? parseRecord(stored.value) : null;
        return record
          ? { status: "expired", expiredAt: record.expiresAt }
          : { status: "unavailable" };
      }
      default:
        return { status: "unavailable" };
    }
  }

  const native = answer.value;
  if (!isObject(native) || typeof native.attester !== "string") return { status: "unavailable" };
  const record = parseRecord(native.record);
  if (!record) return { status: "none" };
  return { status: "found", attester: native.attester, record };
}

type Simulated =
  | { kind: "value"; value: unknown }
  | { kind: "refused"; code: number | null }
  | { kind: "unavailable" };

/**
 * One simulated contract call: the network runs it and answers, and nothing is signed, paid
 * for or written. The caller's identity does not matter for a read, so the attester's public
 * address stands in as the sender.
 */
async function simulate(
  cfg: DirectoryConfig,
  method: string,
  args: xdr.ScVal[],
): Promise<Simulated> {
  let envelope: string;
  try {
    // A simulated call is never submitted, so the sequence number does not matter.
    envelope = new TransactionBuilder(new Account(cfg.attester, "0"), {
      fee: BASE_FEE,
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(new Contract(cfg.contractId).call(method, ...args))
      .setTimeout(30)
      .build()
      .toXDR();
  } catch {
    return { kind: "unavailable" };
  }

  const res = await requestJson(getFetch(cfg.fetch), cfg.rpcUrl, {
    method: "POST",
    body: {
      jsonrpc: "2.0",
      id: 1,
      method: "simulateTransaction",
      params: { transaction: envelope },
    },
  });
  if (!res || res.status !== 200 || !isObject(res.body) || !isObject(res.body.result)) {
    return { kind: "unavailable" };
  }
  const result = res.body.result;
  if (typeof result.error === "string") {
    return { kind: "refused", code: contractErrorCode(result.error) };
  }
  try {
    const first = Array.isArray(result.results) ? (result.results[0] as unknown) : null;
    if (!isObject(first) || typeof first.xdr !== "string") return { kind: "unavailable" };
    return { kind: "value", value: scValToNative(xdr.ScVal.fromXDR(first.xdr, "base64")) };
  } catch {
    return { kind: "unavailable" };
  }
}

function sameAddress(value: xdr.ScVal | undefined, expected: string): boolean {
  try {
    return value !== undefined && Address.fromScVal(value).toString() === expected;
  } catch {
    return false;
  }
}

/**
 * Turns a voucher into the `register` operation, after checking that the voucher is for this
 * contract, this owner and this identifier and nothing else. The owner only ever sends what
 * this check has passed. Throws DirectoryError("bad_voucher").
 */
export function buildRegisterOperation(
  voucher: RegisterVoucher,
  expect: { contractId: string; attester: string; owner: string },
): xdr.Operation {
  let entry: xdr.SorobanAuthorizationEntry;
  try {
    entry = xdr.SorobanAuthorizationEntry.fromXDR(voucher.authEntry, "base64");
  } catch {
    throw new DirectoryError("bad_voucher");
  }
  const root = entry.rootInvocation;
  const fn = root.function;
  if (fn.type !== "sorobanAuthorizedFunctionTypeContractFn")
    throw new DirectoryError("bad_voucher");
  const call = fn.contractFn;
  const args = call.args;
  let identifier = "";
  try {
    const raw: unknown = args[1] === undefined ? null : scValToNative(args[1]);
    if (raw instanceof Uint8Array) identifier = bytesToHex(raw);
  } catch {
    throw new DirectoryError("bad_voucher");
  }
  const ok =
    root.subInvocations.length === 0 &&
    Address.fromScAddress(call.contractAddress).toString() === expect.contractId &&
    voucher.contractId === expect.contractId &&
    call.functionName.toString() === "register" &&
    args.length === 7 &&
    sameAddress(args[0], expect.attester) &&
    voucher.attester === expect.attester &&
    identifier !== "" &&
    identifier === voucher.identifier &&
    sameAddress(args[2], expect.owner) &&
    voucher.owner === expect.owner;
  if (!ok) throw new DirectoryError("bad_voucher");

  return Operation.invokeHostFunction({
    func: xdr.HostFunction.hostFunctionTypeInvokeContract(call),
    auth: [
      // The owner is the transaction's source: its signature on the transaction covers this.
      new xdr.SorobanAuthorizationEntry({
        credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
        rootInvocation: root,
      }),
      // The attester's signed voucher.
      entry,
    ],
  });
}

function asSigner(signer: Keypair | TransactionSigner): TransactionSigner {
  if (typeof signer === "function") return signer;
  return (tx) => {
    tx.sign(signer);
    return tx;
  };
}

function reasonFor(code: number | null): DirectoryErrorReason {
  switch (code) {
    case ERR_NOT_FOUND:
      return "not_found";
    case ERR_EXPIRED:
      return "expired";
    case ERR_NOT_AUTHORIZED:
      return "not_authorized";
    case ERR_RECORD_TAKEN:
      return "taken";
    case ERR_RECIPIENT_MISMATCH:
      return "recipient_changed";
    case ERR_NEW_OWNER_NOT_ACCEPTED:
      return "new_owner";
    default:
      return "rejected";
  }
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function server(rpcUrl: string): rpc.Server {
  return new rpc.Server(rpcUrl, { allowHttp: rpcUrl.startsWith("http://") });
}

/**
 * Simulates one contract call from `source` and returns the transaction, ready to sign.
 * A contract refusal shows up here, before anything is signed or sent.
 */
async function prepare(
  rpcUrl: string,
  source: string,
  operation: xdr.Operation,
  timeoutSeconds = TX_TIMEOUT_SECONDS,
): Promise<Transaction> {
  try {
    const rpcServer = server(rpcUrl);
    const account = await rpcServer.getAccount(source);
    const tx = new TransactionBuilder(account, {
      fee: BASE_FEE,
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(operation)
      .setTimeout(timeoutSeconds)
      .build();
    return await rpcServer.prepareTransaction(tx);
  } catch (err) {
    const code = contractErrorCode(err instanceof Error ? err.message : String(err));
    throw new DirectoryError(code === null ? "unavailable" : reasonFor(code), code);
  }
}

/**
 * Sends a signed transaction and waits until the ledger has decided. Throws
 * DirectoryError("failed") when Stellar included it and the call failed: the fee was paid
 * and nothing else changed.
 */
export async function submitSigned(rpcUrl: string, signed: Transaction): Promise<{ hash: string }> {
  const rpcServer = server(rpcUrl);
  let hash: string;
  try {
    const sent = await rpcServer.sendTransaction(signed);
    if (sent.status === "ERROR") throw new DirectoryError("failed");
    if (sent.status === "TRY_AGAIN_LATER") throw new DirectoryError("unavailable");
    hash = sent.hash;
  } catch (err) {
    if (err instanceof DirectoryError) throw err;
    throw new DirectoryError("unavailable");
  }

  for (let attempt = 0; attempt < POLL_ATTEMPTS; attempt++) {
    await sleep(POLL_INTERVAL_MS);
    let status: string;
    try {
      status = (await rpcServer.getTransaction(hash)).status;
    } catch {
      continue;
    }
    if (status === "SUCCESS") return { hash };
    if (status === "FAILED") throw new DirectoryError("failed");
  }
  throw new DirectoryError("timeout");
}

/** Simulates, signs and sends one contract call from `source`, then waits for the ledger. */
async function send(
  rpcUrl: string,
  source: string,
  operation: xdr.Operation,
  signer: TransactionSigner,
): Promise<{ hash: string }> {
  const prepared = await prepare(rpcUrl, source, operation);
  const signed = await signer(prepared);
  // The signer must return the transaction it was given, never another one.
  if (bytesToHex(signed.hash()) !== bytesToHex(prepared.hash())) throw new DirectoryError("failed");
  return submitSigned(rpcUrl, signed);
}

/**
 * Writes the owner's record to the directory. The owner's wallet sends the transaction and
 * pays the fee; the attester's part is the voucher. Throws DirectoryError.
 */
export async function registerInDirectory(opts: {
  rpcUrl: string;
  /** The contract and attester this app trusts; the voucher must match both. */
  contractId: string;
  attester: string;
  voucher: RegisterVoucher;
  /** The owner's key in memory, or a function that asks the owner's wallet to sign. */
  signer: Keypair | TransactionSigner;
}): Promise<{ hash: string }> {
  const operation = buildRegisterOperation(opts.voucher, {
    contractId: opts.contractId,
    attester: opts.attester,
    owner: opts.voucher.owner,
  });
  return send(opts.rpcUrl, opts.voucher.owner, operation, asSigner(opts.signer));
}

/**
 * Deletes the owner's record. Only the owner signs; no service takes part, so nobody can
 * stop an owner from unlinking. Throws DirectoryError.
 */
export async function revokeInDirectory(opts: {
  rpcUrl: string;
  contractId: string;
  attester: string;
  identifier: string;
  owner: string;
  signer: Keypair | TransactionSigner;
}): Promise<{ hash: string }> {
  const operation = new Contract(opts.contractId).call(
    "revoke",
    addressScVal(opts.owner),
    addressScVal(opts.attester),
    identifierScVal(opts.identifier),
  );
  return send(opts.rpcUrl, opts.owner, operation, asSigner(opts.signer));
}

/** "1.5" XLM as stroops. Throws DirectoryError("rejected") for anything that is not an amount. */
function toStroops(amountXlm: string): bigint {
  const match = /^(\d+)(?:\.(\d{1,7}))?$/.exec(amountXlm.trim());
  if (!match) throw new DirectoryError("rejected");
  const stroops = BigInt(match[1]!) * 10_000_000n + BigInt((match[2] ?? "").padEnd(7, "0") || "0");
  if (stroops <= 0n) throw new DirectoryError("rejected");
  return stroops;
}

/**
 * Builds a payment that goes through the pay contract (contracts/pay): Stellar checks the
 * record again in the same transaction and moves the money only if the number still points
 * to `to`. A payment prepared before an unlink fails afterwards instead of paying.
 *
 * Returns the transaction ready to sign; send it with submitSigned. Throws DirectoryError
 * when the contract already refuses the payment (for example "not_found").
 */
export async function prepareCheckedPayment(opts: {
  rpcUrl: string;
  /** The pay contract (C...) and the XLM asset contract of this network (C...). */
  payContractId: string;
  nativeAssetId: string;
  attester: string;
  identifier: string;
  from: string;
  /** The recipient the payer confirmed. */
  to: string;
  /** Decimal XLM, up to 7 places, for example "1.5". */
  amountXlm: string;
  /** The payer accepts a number that changed hands less than 7 days ago. */
  acceptNewOwner: boolean;
  /** How long the signed payment stays valid, in seconds. */
  validForSeconds?: number;
}): Promise<Transaction> {
  const operation = new Contract(opts.payContractId).call(
    "pay",
    addressScVal(opts.from),
    identifierScVal(opts.identifier),
    xdr.ScVal.scvVec([addressScVal(opts.attester)]),
    u64ScVal(0),
    addressScVal(opts.nativeAssetId),
    nativeToScVal(toStroops(opts.amountXlm), { type: "i128" }),
    addressScVal(opts.to),
    xdr.ScVal.scvBool(opts.acceptNewOwner),
  );
  return prepare(opts.rpcUrl, opts.from, operation, opts.validForSeconds);
}
