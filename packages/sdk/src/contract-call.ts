import { bytesToHex, hexToBytes, isIdentifier } from "@mergenpay/core";
import {
  Account,
  Address,
  BASE_FEE,
  Contract,
  Keypair,
  Networks,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
  type Transaction,
} from "@stellar/stellar-sdk";
import {
  MergenError,
  contractErrorCode,
  errorFromRpc,
  type MergenErrorReason,
  type Refusal,
} from "./errors";
import { isObject } from "./http";
import { askRpc, readAccount, server, soonest } from "./rpc";
import { comesNext, freshAccount, freshSimulation, inner, isThere, markUsed } from "./sequence";

/**
 * Calls to a contract on Stellar, both ways: a simulated read, which needs no key and costs
 * nothing, and a signed transaction, which is followed until the network has decided.
 *
 * The clients of the contracts (directory.ts, checked-payment.ts, move.ts, orders.ts and
 * assistant.ts) are built on this file. Everything is for the test network unless
 * `networkPassphrase` names another one: nothing here reaches the main network by default.
 */

/** Where to send a transaction, and the network it is signed for. */
export type NetworkTarget = {
  /** Soroban RPC URL. */
  rpcUrl: string;
  /** The network's passphrase. The test network's when left out. */
  networkPassphrase?: string;
  /**
   * In place of the global `fetch`, for what this package asks itself. What goes through
   * Stellar's own SDK, such as sending a transaction, always takes the global one.
   */
  fetch?: typeof fetch;
};

/** What a read needs: where to ask, and which contract. */
export type ReadConfig = NetworkTarget & { contractId: string };

/** The account to ask as: 32 zero bytes, which nobody has a key to. */
const NOBODY = StrKey.encodeEd25519PublicKey(new Uint8Array(32));

/** The passphrase a target names, or the test network's. */
export function passphraseOf(target: { networkPassphrase?: string }): string {
  return target.networkPassphrase ?? Networks.TESTNET;
}

/** Signs a transaction: a key held in memory, or a wallet that asks its owner. */
export type TransactionSigner = (tx: Transaction) => Transaction | Promise<Transaction>;

/**
 * What a transaction offers for its place in a ledger, in stroops: 0.001 XLM. The network takes
 * the going rate and no more, usually 100. With an offer of 100, a transaction waits outside
 * whenever ledgers are full, and a person watches a spinner for a minute and a half.
 */
export const INCLUSION_FEE = "10000";

/** A ledger closes about every 5 seconds, and a person is watching: ask often. */
const POLL_INTERVAL_MS = 500;
/** The network forgets a transaction that it could not place for some ledgers. */
const HAND_OVER_AGAIN_SECONDS = 12;
const RESEND_PAUSE_MS = 1000;
const TX_TIMEOUT_SECONDS = 90;
/** A person has to find and read a request in their wallet, so a wallet gets longer than a key. */
const WALLET_TX_TIMEOUT_SECONDS = 240;
/** How often a transaction is handed over again when the network did not take it. */
const SEND_ATTEMPTS = 4;
/** How long to keep asking after a transaction's last valid second, for a ledger to close. */
const GRACE_SECONDS = 15;
/**
 * The most one call may cost, in XLM. A payment costs about 0.002 and a link about 0.1. The fee
 * is proposed by the RPC server, so a wrong or a hostile answer must not be signed.
 */
const MAX_FEE_XLM = 1;
/** What a caller may know better than the defaults. */
export type CallOptions = { timeoutSeconds?: number; maxFeeXlm?: number };

export function identifierScVal(identifier: string): xdr.ScVal {
  if (!isIdentifier(identifier)) throw new MergenError("bad_voucher");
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
 * for or written. The caller's identity does not matter for a read, so nobody's address stands
 * in as the sender.
 */
export async function simulate(
  cfg: ReadConfig,
  method: string,
  args: xdr.ScVal[],
): Promise<Simulated> {
  let envelope: string;
  try {
    // A simulated call is never submitted, so the sequence number does not matter.
    envelope = new TransactionBuilder(new Account(NOBODY, "0"), {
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

  const result = await askRpc(cfg, "simulateTransaction", { transaction: envelope }).catch(
    () => null,
  );
  if (!result) return { kind: "unavailable" };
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

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * The answers that a moment can change. Several RPC servers stand behind one address, and they
 * can be a ledger apart: an account that was funded a second ago may not be there yet for the
 * one that answers.
 */
const PASSING: ReadonlySet<MergenErrorReason> = new Set(["no_account", "rejected", "unavailable"]);
const PREPARE_ATTEMPTS = 4;
const PREPARE_PAUSE_MS = 800;
/** A ledger takes five to six seconds. After that, a server that was one behind has caught up. */
const LEDGER_MS = 6_000;

/**
 * Whose approval was not accepted, by the server's log of the call. The error text does not say
 * it. In the log, the network itself names the address and why. The last entry counts: an
 * account may have asked another one on the way. Null when the log does not tell.
 */
export function refusalIn(events: readonly xdr.DiagnosticEvent[]): Refusal | null {
  for (const { event } of [...events].reverse()) {
    const { topics, data } = event.body.v0;
    const [, kind] = topics;
    if (kind?.type !== "scvError" || kind.error.type !== "sceAuth") continue;
    if (data.type !== "scvVec") continue;
    const [, who, why] = data.vec ?? [];
    if (who?.type !== "scvAddress") continue;
    const error = why?.type === "scvError" ? why.error : null;
    return {
      by: Address.fromScVal(who).toString(),
      code: error?.type === "sceContract" ? error.contractCode : null,
      isMissing: error?.type === "sceStorage",
    };
  }
  return null;
}

/**
 * Simulates one contract call from `source` and returns the transaction, ready to sign.
 * A contract refusal shows up here, before anything is signed or sent. Nothing is written, so
 * after an answer that a moment can change it simply asks again.
 */
export async function prepare(
  target: NetworkTarget,
  source: string,
  operation: xdr.Operation,
  { timeoutSeconds = TX_TIMEOUT_SECONDS, maxFeeXlm = MAX_FEE_XLM }: CallOptions = {},
): Promise<Transaction> {
  const rpcServer = server(target.rpcUrl);
  const networkPassphrase = passphraseOf(target);
  const once = async (): Promise<Transaction> => {
    const account = await freshAccount(
      () => soonest(() => readAccount(rpcServer, source)),
      networkPassphrase,
      source,
    );
    const tx = new TransactionBuilder(account, { fee: INCLUSION_FEE, networkPassphrase })
      .addOperation(operation)
      .setTimeout(timeoutSeconds)
      .build();
    const simulated = await freshSimulation(
      () => soonest(() => rpcServer.simulateTransaction(tx)),
      networkPassphrase,
    );
    if (rpc.Api.isSimulationError(simulated)) {
      throw errorFromRpc(new Error(simulated.error), refusalIn(simulated.events));
    }
    return rpc.assembleTransaction(tx, simulated).build();
  };

  const began = Date.now();
  for (let attempt = 1; ; attempt++) {
    try {
      const prepared = await once();
      if (Number(prepared.fee) > maxFeeXlm * 1e7) throw new MergenError("fee_too_high");
      return prepared;
    } catch (err) {
      const error = err instanceof MergenError ? err : errorFromRpc(err);
      if (!PASSING.has(error.reason)) throw error;
      // A server that is a ledger behind does not know an account that was just made. So for one
      // that is there for sure, this goes on until a ledger is over.
      const isLate =
        error.reason !== "rejected" &&
        isThere(networkPassphrase, source) &&
        Date.now() - began < LEDGER_MS;
      if (attempt >= PREPARE_ATTEMPTS && !isLate) throw error;
      await sleep(PREPARE_PAUSE_MS);
    }
  }
}

/** The part of the RPC client `submitSigned` needs. Tests pass a stand-in. */
export type TransactionGateway = {
  /** With "ERROR", `errorResult` says why the network refused it. */
  send(tx: Transaction): Promise<{ status: string; errorResult?: { result: { type: string } } }>;
  /**
   * `ledgerTime` is when the newest ledger closed, in unix seconds. Once a ledger has the
   * transaction, `ledger` is its number, and `returned` is what the call answered.
   */
  status(hash: string): Promise<{
    status: string;
    ledgerTime: number;
    ledger?: number;
    returned?: xdr.ScVal;
  }>;
};

function gatewayOf(rpcUrl: string): TransactionGateway {
  const rpcServer = server(rpcUrl);
  return {
    send: (tx) => {
      // When the first machine is late, the next one gets the same transaction beside it. Then a
      // no of one of them is not the last word while another may still have taken it.
      let open = 0;
      return soonest(async () => {
        open += 1;
        const answer = await rpcServer.sendTransaction(tx);
        open -= 1;
        const isTaken = answer.status === "PENDING" || answer.status === "DUPLICATE";
        if (!isTaken && open > 0) throw new MergenError("unavailable");
        return answer;
      });
    },
    status: async (hash) => {
      const answer = await soonest(() => rpcServer.getTransaction(hash));
      return {
        status: answer.status,
        ledgerTime: Number(answer.latestLedgerCloseTime),
        ledger: "ledger" in answer ? answer.ledger : undefined,
        returned: "returnValue" in answer ? answer.returnValue : undefined,
      };
    },
  };
}

/** The last second at which a ledger may take the transaction, or null when it has no end. */
function validUntil(tx: Transaction): number | null {
  const maxTime = Number(inner(tx).timeBounds?.maxTime ?? 0);
  return Number.isFinite(maxTime) && maxTime > 0 ? maxTime : null;
}

/**
 * Sends a signed transaction and waits until the network has decided.
 *
 * A dropped connection is not an answer. The transaction may have arrived, so this keeps
 * asking for as long as a ledger could still take it, and says "not_included" only when a
 * ledger has closed after that. While no ledger has it, it is handed over again now and then.
 * Sending the same signed transaction again is safe, also in a second call: it has the same
 * hash, a ledger takes it once, and the answer is what became of it the first time.
 *
 * Throws MergenError: "failed" when a ledger took it and the call failed (the fee was paid
 * and nothing else changed), "not_included" when no ledger took it and none can, "timeout"
 * when the network could not be asked until the end. All three carry the hash.
 *
 * `returned` is the value the contract's function returned, for callers that need it.
 */
export async function submitSigned(
  rpcUrl: string,
  signed: Transaction,
  deps: {
    gateway?: TransactionGateway;
    pause?: (ms: number) => Promise<void>;
    now?: () => number;
  } = {},
): Promise<{ hash: string; returned?: xdr.ScVal }> {
  const gateway = deps.gateway ?? gatewayOf(rpcUrl);
  const pause = deps.pause ?? sleep;
  const now = deps.now ?? (() => Math.floor(Date.now() / 1000));
  const hash = bytesToHex(signed.hash());
  const end = validUntil(signed) ?? now() + TX_TIMEOUT_SECONDS;

  // True once the network has the transaction, or may have it.
  let handedOver = false;
  /** Whether a ledger has it, or may have it, because an earlier call handed it over. */
  const taken = () =>
    gateway.status(hash).then(
      ({ status }) => status === "SUCCESS" || status === "FAILED",
      () => true,
    );
  for (let attempt = 1; attempt <= SEND_ATTEMPTS; attempt++) {
    let answer: Awaited<ReturnType<TransactionGateway["send"]>> | null = null;
    const triedAt = now();
    try {
      answer = await gateway.send(signed);
    } catch {
      // The request may have arrived even though the answer did not.
      handedOver = true;
      // Silence for that long is no broken connection: now it is time to look for it.
      if (now() - triedAt >= HAND_OVER_AGAIN_SECONDS) break;
    }
    const status = answer?.status;
    if (status === "PENDING" || status === "DUPLICATE") {
      handedOver = true;
      break;
    }
    // A server that has not seen this account's last transaction refuses the one after it. A
    // moment later it takes the same one.
    const early =
      attempt < SEND_ATTEMPTS &&
      answer?.errorResult?.result.type === "txBadSeq" &&
      comesNext(signed);
    if (status === "ERROR" && !early) {
      // Refused outright. That can also mean "already taken", after a lost answer or an earlier
      // call with the same transaction, and then the look-up below finds it.
      handedOver ||= await taken();
      if (!handedOver) throw new MergenError("not_included", null, hash);
      break;
    }
    if (attempt < SEND_ATTEMPTS) await pause(RESEND_PAUSE_MS * attempt);
  }
  // Too busy to take it, every time: it never left this side, unless in an earlier call.
  handedOver ||= await taken();
  if (!handedOver) throw new MergenError("unavailable");

  let handedOverAt = now();
  for (;;) {
    await pause(POLL_INTERVAL_MS);
    let seen: Awaited<ReturnType<TransactionGateway["status"]>> | null = null;
    try {
      seen = await gateway.status(hash);
    } catch {
      // Offline for a moment: ask again.
    }
    if (seen?.status === "SUCCESS" || seen?.status === "FAILED") markUsed(signed, seen.ledger);
    if (seen?.status === "SUCCESS") return { hash, returned: seen.returned };
    if (seen?.status === "FAILED") throw new MergenError("failed", null, hash);
    if (seen?.status === "NOT_FOUND" && seen.ledgerTime > end) {
      throw new MergenError("not_included", null, hash);
    }
    if (now() > end + GRACE_SECONDS) throw new MergenError("timeout", null, hash);
    if (seen?.status === "NOT_FOUND" && now() - handedOverAt >= HAND_OVER_AGAIN_SECONDS) {
      handedOverAt = now();
      // Whatever it answers, the next look says how things stand.
      await gateway.send(signed).catch(() => undefined);
    }
  }
}

/** Simulates, signs and sends one contract call from `source`, then waits for the ledger. */
export async function send(
  target: NetworkTarget,
  source: string,
  operation: xdr.Operation,
  signer: Keypair | TransactionSigner,
  options: CallOptions = {},
): Promise<{ hash: string; returned?: xdr.ScVal }> {
  const timeoutSeconds =
    typeof signer === "function" ? WALLET_TX_TIMEOUT_SECONDS : TX_TIMEOUT_SECONDS;
  const prepared = await prepare(target, source, operation, { timeoutSeconds, ...options });
  let signed: Transaction;
  try {
    signed = await asSigner(signer)(prepared);
  } catch (err) {
    throw new MergenError("declined", null, null, { cause: err });
  }
  // The signer must return the transaction it was given, never another one.
  if (bytesToHex(signed.hash()) !== bytesToHex(prepared.hash())) {
    throw new MergenError("declined");
  }
  return submitSigned(target.rpcUrl, signed);
}
