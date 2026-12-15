import { bytesToHex, hexToBytes, isIdentifier } from "@mergen/core";
import {
  Account,
  Address,
  BASE_FEE,
  Contract,
  Keypair,
  Networks,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
  type Transaction,
} from "@stellar/stellar-sdk";
import { getFetch, isObject, requestJson } from "./http";

/**
 * Calls to a contract on Stellar, both ways: a simulated read, which needs no key and costs
 * nothing, and a signed transaction, which is followed until the network has decided.
 *
 * The directory client (directory.ts) and the pay contract client (checked-payment.ts) are
 * built on this file. Everything is for the test network unless `networkPassphrase` names
 * another one: nothing here reaches the main network by default.
 */

/** Where to send a transaction, and the network it is signed for. */
export type NetworkTarget = {
  /** Soroban RPC URL. */
  rpcUrl: string;
  /** The network's passphrase. The test network's when left out. */
  networkPassphrase?: string;
};

/** What a read needs: where to ask, which contract, and an address to ask as. */
type ReadConfig = NetworkTarget & {
  contractId: string;
  attester: string;
  fetch?: typeof fetch;
};

/** The passphrase a target names, or the test network's. */
export function passphraseOf(target: { networkPassphrase?: string }): string {
  return target.networkPassphrase ?? Networks.TESTNET;
}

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
  /** The recipient has not opened a line for this asset, so it cannot receive it. */
  | "no_line"
  /** The payer does not have this much of the asset. */
  | "not_enough"
  /** The owner does not have the half XLM that the network holds back for a new line. */
  | "low_reserve"
  /** The network asked for a fee far above what these calls cost. Nothing was signed. */
  | "fee_too_high"
  | "rejected"
  /** The wallet, or the person holding it, did not sign. Nothing was sent. */
  | "declined"
  /** A ledger took the transaction and the call in it failed. The fee was paid. */
  | "failed"
  /** No ledger took the transaction, and none can any more: it was refused or ran out of time. */
  | "not_included"
  /** Sent, and the network could not be asked how it ended. `hash` says which transaction. */
  | "timeout"
  | "unavailable";

/**
 * A call to the directory or the pay contract did not go through. `reason` is safe to branch on. Nothing was changed,
 * unless it is "timeout": then the outcome is not known yet, and `hash` is the transaction
 * to look up.
 */
export class DirectoryError extends Error {
  override readonly name = "DirectoryError";
  readonly reason: DirectoryErrorReason;
  /** The contract's own error code, when the contract refused the call. */
  readonly code: number | null;
  /** The transaction, once it has been handed to the network. */
  readonly hash: string | null;
  constructor(
    reason: DirectoryErrorReason,
    code: number | null = null,
    hash: string | null = null,
  ) {
    super(`Directory call failed: ${reason}${code === null ? "" : ` (#${code})`}`);
    this.reason = reason;
    this.code = code;
    this.hash = hash;
  }
}

/** The directory contract's error numbers (contracts/directory/src/lib.rs). */
export const ERR_NOT_FOUND = 100;
export const ERR_EXPIRED = 101;
export const ERR_CONFLICT = 102;
const ERR_NOT_AUTHORIZED = 107;
const ERR_RECORD_TAKEN = 108;
const ERR_ON_HOLD = 112;
/** The pay contract's own error numbers (contracts/pay/src/lib.rs). */
const ERR_RECIPIENT_MISMATCH = 122;
const ERR_NEW_OWNER_NOT_ACCEPTED = 123;
/** Numbers the asset's own contract answers with. They come through the pay contract as they are. */
const ERR_ASSET_BALANCE = 10;
const ERR_ASSET_NO_LINE = 13;
const ERR_ASSET_LOW_RESERVE = 14;

const POLL_INTERVAL_MS = 1000;
const TX_TIMEOUT_SECONDS = 90;
/** A person has to find and read a request in their wallet, so a wallet gets longer than a key. */
const WALLET_TX_TIMEOUT_SECONDS = 240;
/** How often a transaction is handed over again when the network did not take it. */
const SEND_ATTEMPTS = 4;
/** How long to keep asking after a transaction's last valid second, for a ledger to close. */
const GRACE_SECONDS = 15;
/**
 * The most one call may cost, in stroops: 1 XLM. These calls cost about a hundredth of that.
 * The fee is proposed by the RPC server, so a wrong or a hostile answer must not be signed.
 */
const MAX_FEE_STROOPS = 10_000_000;

/** The contract error number inside an RPC error text, for example "Error(Contract, #100)". */
export function contractErrorCode(text: unknown): number | null {
  if (typeof text !== "string") return null;
  const match = /Error\(Contract, #(\d+)\)/.exec(text);
  return match ? Number(match[1]) : null;
}

export function identifierScVal(identifier: string): xdr.ScVal {
  if (!isIdentifier(identifier)) throw new DirectoryError("bad_voucher");
  return nativeToScVal(hexToBytes(identifier), { type: "bytes" });
}

export function addressScVal(address: string): xdr.ScVal {
  return new Address(address).toScVal();
}

export function u64ScVal(value: number): xdr.ScVal {
  return nativeToScVal(BigInt(value), { type: "u64" });
}

/**
 * The authorization of the transaction's own source account: its signature on the transaction
 * covers it, so there is nothing more to sign.
 */
export function approvedBySource(
  rootInvocation: xdr.SorobanAuthorizedInvocation,
): xdr.SorobanAuthorizationEntry {
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation,
  });
}

export type Simulated =
  | { kind: "value"; value: unknown }
  | { kind: "refused"; code: number | null }
  | { kind: "unavailable" };

/**
 * One simulated contract call: the network runs it and answers, and nothing is signed, paid
 * for or written. The caller's identity does not matter for a read, so the attester's public
 * address stands in as the sender.
 */
export async function simulate(
  cfg: ReadConfig,
  method: string,
  args: xdr.ScVal[],
): Promise<Simulated> {
  let envelope: string;
  try {
    // A simulated call is never submitted, so the sequence number does not matter.
    envelope = new TransactionBuilder(new Account(cfg.attester, "0"), {
      fee: BASE_FEE,
      networkPassphrase: passphraseOf(cfg),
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
    // A number on hold is kept for the owner it was taken from: to anyone else it is taken.
    case ERR_RECORD_TAKEN:
    case ERR_ON_HOLD:
      return "taken";
    case ERR_RECIPIENT_MISMATCH:
      return "recipient_changed";
    case ERR_NEW_OWNER_NOT_ACCEPTED:
      return "new_owner";
    case ERR_ASSET_BALANCE:
      return "not_enough";
    case ERR_ASSET_NO_LINE:
      return "no_line";
    case ERR_ASSET_LOW_RESERVE:
      return "low_reserve";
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
export async function prepare(
  target: NetworkTarget,
  source: string,
  operation: xdr.Operation,
  timeoutSeconds = TX_TIMEOUT_SECONDS,
): Promise<Transaction> {
  let prepared: Transaction;
  try {
    const rpcServer = server(target.rpcUrl);
    const account = await rpcServer.getAccount(source);
    const tx = new TransactionBuilder(account, {
      fee: BASE_FEE,
      networkPassphrase: passphraseOf(target),
    })
      .addOperation(operation)
      .setTimeout(timeoutSeconds)
      .build();
    prepared = await rpcServer.prepareTransaction(tx);
  } catch (err) {
    const code = contractErrorCode(err instanceof Error ? err.message : String(err));
    throw new DirectoryError(code === null ? "unavailable" : reasonFor(code), code);
  }
  if (Number(prepared.fee) > MAX_FEE_STROOPS) throw new DirectoryError("fee_too_high");
  return prepared;
}

/** The part of the RPC client `submitSigned` needs. Tests pass a stand-in. */
export type TransactionGateway = {
  send(tx: Transaction): Promise<{ status: string }>;
  /** `ledgerTime` is when the newest ledger closed, in unix seconds. */
  status(hash: string): Promise<{ status: string; ledgerTime: number }>;
};

function gatewayOf(rpcUrl: string): TransactionGateway {
  const rpcServer = server(rpcUrl);
  return {
    send: (tx) => rpcServer.sendTransaction(tx),
    status: async (hash) => {
      const answer = await rpcServer.getTransaction(hash);
      return { status: answer.status, ledgerTime: Number(answer.latestLedgerCloseTime) };
    },
  };
}

/** The last second at which a ledger may take the transaction, or null when it has no end. */
function validUntil(tx: Transaction): number | null {
  const maxTime = Number(tx.timeBounds?.maxTime ?? 0);
  return Number.isFinite(maxTime) && maxTime > 0 ? maxTime : null;
}

/**
 * Sends a signed transaction and waits until the network has decided.
 *
 * A dropped connection is not an answer. The transaction may have arrived, so this keeps
 * asking for as long as a ledger could still take it, and says "not_included" only when a
 * ledger has closed after that. Sending the same signed transaction again is safe: it has the
 * same hash, and a ledger takes it once.
 *
 * Throws DirectoryError: "failed" when a ledger took it and the call failed (the fee was paid
 * and nothing else changed), "not_included" when no ledger took it and none can, "timeout"
 * when the network could not be asked until the end. All three carry the hash.
 */
export async function submitSigned(
  rpcUrl: string,
  signed: Transaction,
  deps: {
    gateway?: TransactionGateway;
    pause?: (ms: number) => Promise<void>;
    now?: () => number;
  } = {},
): Promise<{ hash: string }> {
  const gateway = deps.gateway ?? gatewayOf(rpcUrl);
  const pause = deps.pause ?? sleep;
  const now = deps.now ?? (() => Math.floor(Date.now() / 1000));
  const hash = bytesToHex(signed.hash());
  const end = validUntil(signed) ?? now() + TX_TIMEOUT_SECONDS;

  // True once the network has the transaction, or may have it.
  let handedOver = false;
  for (let attempt = 1; attempt <= SEND_ATTEMPTS; attempt++) {
    let status: string | null = null;
    try {
      status = (await gateway.send(signed)).status;
    } catch {
      // The request may have arrived even though the answer did not.
      handedOver = true;
    }
    if (status === "PENDING" || status === "DUPLICATE") {
      handedOver = true;
      break;
    }
    if (status === "ERROR") {
      // Refused outright. After a lost answer the refusal can also mean "already taken", and
      // then the look-up below finds it.
      if (!handedOver) throw new DirectoryError("not_included", null, hash);
      break;
    }
    if (attempt < SEND_ATTEMPTS) await pause(POLL_INTERVAL_MS * attempt);
  }
  // Too busy to take it, every time: it never left this side.
  if (!handedOver) throw new DirectoryError("unavailable");

  for (;;) {
    await pause(POLL_INTERVAL_MS);
    let seen: { status: string; ledgerTime: number } | null = null;
    try {
      seen = await gateway.status(hash);
    } catch {
      // Offline for a moment: ask again.
    }
    if (seen?.status === "SUCCESS") return { hash };
    if (seen?.status === "FAILED") throw new DirectoryError("failed", null, hash);
    if (seen?.status === "NOT_FOUND" && seen.ledgerTime > end) {
      throw new DirectoryError("not_included", null, hash);
    }
    if (now() > end + GRACE_SECONDS) throw new DirectoryError("timeout", null, hash);
  }
}

/** Simulates, signs and sends one contract call from `source`, then waits for the ledger. */
export async function send(
  target: NetworkTarget,
  source: string,
  operation: xdr.Operation,
  signer: Keypair | TransactionSigner,
): Promise<{ hash: string }> {
  const seconds = typeof signer === "function" ? WALLET_TX_TIMEOUT_SECONDS : TX_TIMEOUT_SECONDS;
  const prepared = await prepare(target, source, operation, seconds);
  let signed: Transaction;
  try {
    signed = await asSigner(signer)(prepared);
  } catch {
    throw new DirectoryError("declined");
  }
  // The signer must return the transaction it was given, never another one.
  if (bytesToHex(signed.hash()) !== bytesToHex(prepared.hash())) {
    throw new DirectoryError("declined");
  }
  return submitSigned(target.rpcUrl, signed);
}
