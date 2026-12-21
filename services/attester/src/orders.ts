import { bytesToHex } from "@mergenpay/core";
import { contractErrorCode, freshAccount, submitSigned } from "@mergenpay/sdk";
import {
  BASE_FEE,
  Contract,
  Keypair,
  nativeToScVal,
  rpc,
  TransactionBuilder,
  xdr,
  type Transaction,
} from "@stellar/stellar-sdk";
import type { Chain } from "./chain";
import { readContract, Refused } from "./contract-read";
import { derivedKey } from "./derived-key";

/**
 * Triggering a standing order that is due.
 *
 * A standing order lives in the mandate contract, and the money stays in the payer's wallet
 * until then. Anybody may trigger it, and nobody can change it by doing so: who is paid, how
 * much and when is the contract's business, and it refuses an order that is not due, was
 * stopped, or whose number is no longer the same person's. This service only sends the
 * transaction and pays its fee, so that a payment does not wait for somebody's open page.
 *
 * The fee comes from an account of its own, with a key that can do nothing else. The
 * attester's key still never sends a transaction.
 */

export type RunOutcome =
  | { kind: "ran"; hash: string }
  /** The contract said no. `code` is its own error number (contracts/mandate). */
  | { kind: "refused"; code: number | null }
  /** Sent, and not known yet how it ended. */
  | { kind: "unknown"; hash: string }
  | { kind: "unavailable" };

/** Shorter than in an app, so that the answer comes before the host stops waiting for it. */
const VALID_SECONDS = 18;
/** The most one run may cost, in stroops: a tenth of an XLM. */
const MAX_FEE_STROOPS = 1_000_000;
/**
 * How long Stellar's server has for one question. Without an end, one question that is never
 * answered would keep this order waiting for good, and every later one behind it.
 */
const RPC_TIMEOUT_MS = 5_000;
/** The question that comes before a run has less: it only saves work, and can be skipped. */
const ASK_TIMEOUT_MS = 2_500;
/**
 * Whoever asks has an answer after this long: a host stops waiting for a function after 30
 * seconds (vercel.json), and following a transaction to its end can take longer than that.
 */
const ANSWER_WITHIN_MS = 22_000;
/** One account sends one transaction after the other. Whoever comes later than this is told so. */
const MAX_WAITING = 3;

let waiting = 0;
let last: Promise<unknown> = Promise.resolve();

/** The account that pays for running orders. */
export async function runnerOf(attesterSecret: string): Promise<Keypair> {
  return Keypair.fromRawEd25519Seed(await derivedKey(attesterSecret, "mergen/order-runner/v1"));
}

/**
 * The contract's own "no" to running this order now, as its error number. Null when it says
 * yes, and also when it could not be asked: then the run itself finds out.
 *
 * It is asked as a read, with no account and no fee. So an order that is not due takes no
 * place in the line of transactions, and nothing of what everybody together may send.
 */
export async function refusalOf(
  chain: Chain,
  mandateId: string,
  id: bigint,
): Promise<number | null> {
  const { networkPassphrase, rpcUrl } = chain;
  try {
    const mandate = { contractId: mandateId, networkPassphrase, rpcUrls: [rpcUrl] };
    await readContract(mandate, "run", [nativeToScVal(id, { type: "u64" })], ASK_TIMEOUT_MS);
    return null;
  } catch (err) {
    return err instanceof Refused ? err.code : null;
  }
}

export async function runOrder(
  chain: Chain & { secret: string },
  mandateId: string,
  id: bigint,
  friendbotUrl: string,
  /** Told about work that may go on after the answer, for a host that would otherwise end it. */
  outlive: (work: Promise<unknown>) => void = () => undefined,
): Promise<RunOutcome> {
  if (waiting >= MAX_WAITING) return { kind: "unavailable" };
  waiting += 1;
  const until = Date.now() + ANSWER_WITHIN_MS;
  /** This order's transaction, from the moment it is signed. */
  const sent: { hash?: string } = {};
  const turn = last.then(() => send(chain, mandateId, id, friendbotUrl, until, sent));
  // The next order still waits for this one to end, however early its caller was answered.
  last = turn.catch(() => undefined);
  outlive(last);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<RunOutcome>((resolve) => {
    const outcome = (): RunOutcome =>
      sent.hash ? { kind: "unknown", hash: sent.hash } : { kind: "unavailable" };
    timer = setTimeout(() => resolve(outcome()), ANSWER_WITHIN_MS);
  });
  try {
    return await Promise.race([turn, late]);
  } catch {
    return { kind: "unavailable" };
  } finally {
    clearTimeout(timer);
    waiting -= 1;
  }
}

async function send(
  chain: Chain & { secret: string },
  mandateId: string,
  id: bigint,
  friendbotUrl: string,
  until: number,
  sent: { hash?: string },
): Promise<RunOutcome> {
  // Its caller was told "not now" while it waited for its turn: then nothing is sent either.
  if (Date.now() >= until) return { kind: "unavailable" };
  const server = new rpc.Server(chain.rpcUrl, {
    allowHttp: chain.rpcUrl.startsWith("http://"),
    timeout: RPC_TIMEOUT_MS,
  });
  const runner = await runnerOf(chain.secret);
  const account = await accountOf(chain, server, runner, friendbotUrl);
  let prepared: Transaction;
  try {
    prepared = await server.prepareTransaction(
      new TransactionBuilder(account, {
        fee: BASE_FEE,
        networkPassphrase: chain.networkPassphrase,
      })
        .addOperation(new Contract(mandateId).call("run", nativeToScVal(id, { type: "u64" })))
        .setTimeout(VALID_SECONDS)
        .build(),
    );
  } catch (err) {
    const code = contractErrorCode(err instanceof Error ? err.message : String(err));
    return code === null ? { kind: "unavailable" } : { kind: "refused", code };
  }
  // The fee is proposed by the server, so a wrong or a hostile answer must not be signed.
  if (Number(prepared.fee) > MAX_FEE_STROOPS) return { kind: "unavailable" };
  if (Date.now() >= until) return { kind: "unavailable" };
  prepared.sign(runner);
  sent.hash = bytesToHex(prepared.hash());
  try {
    const { hash } = await submitSigned(chain.rpcUrl, prepared, { gateway: gatewayOf(server) });
    return { kind: "ran", hash };
  } catch (err) {
    const { reason, hash } = err as { reason?: unknown; hash?: unknown };
    if (reason === "timeout" && typeof hash === "string") return { kind: "unknown", hash };
    // It passed the simulation a moment ago: somebody else has just run the same order.
    return reason === "failed" ? { kind: "refused", code: null } : { kind: "unavailable" };
  }
}

/** Hands a transaction over and follows it through the same server, with its time limit. */
function gatewayOf(server: rpc.Server): NonNullable<Parameters<typeof submitSigned>[2]>["gateway"] {
  return {
    send: (tx) => server.sendTransaction(tx),
    status: async (hash) => {
      const answer = await server.getTransaction(hash);
      return { status: answer.status, ledgerTime: Number(answer.latestLedgerCloseTime) };
    },
  };
}

/** The fee account as Stellar knows it. The first run on a new host asks for test money. */
async function accountOf(
  { networkPassphrase }: Chain,
  server: rpc.Server,
  runner: Keypair,
  friendbotUrl: string,
) {
  // Asked this way, "there is no such account" and "nobody answered" can be told apart.
  const key = new xdr.LedgerKeyAccount({ accountId: runner.xdrPublicKey() });
  const { entries } = await server.getLedgerEntries(xdr.LedgerKey.account(key));
  if (entries.length === 0) {
    const url = new URL(friendbotUrl);
    url.searchParams.set("addr", runner.publicKey());
    await fetch(url, { signal: AbortSignal.timeout(15_000) });
  }
  // One order runs right after the other, so the number has to be newer than the last one's.
  const address = runner.publicKey();
  return freshAccount(() => server.getAccount(address), networkPassphrase, address);
}
