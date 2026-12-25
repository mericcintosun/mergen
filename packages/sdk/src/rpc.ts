/**
 * How this package asks Stellar's server.
 *
 * Several machines stand behind one address, and now and then one of them takes half a minute
 * for what the others answer at once. The next question usually reaches another one. So a
 * question that is still open after a few seconds is asked again, and the first answer counts.
 */
import { Account, Keypair, rpc, xdr } from "@stellar/stellar-sdk";
import { MergenError, errorFromRpc } from "./errors";
import { getFetch, isObject, requestJson, type FetchLike } from "./http";

/**
 * How long one question may take in all. Without an end, a question that is never answered
 * would keep a payment waiting for good. An ordinary answer takes a second or two.
 */
export const RPC_TIMEOUT_MS = 15_000;
/** An answer that takes longer than this is late. */
export const LATE_MS = 3_000;
const MOST_ASKED = 3;

export function server(rpcUrl: string): rpc.Server {
  const allowHttp = rpcUrl.startsWith("http://");
  return new rpc.Server(rpcUrl, { allowHttp, timeout: RPC_TIMEOUT_MS });
}

/**
 * An account with the number of its last transaction. Stellar's own SDK has `getAccount` for
 * this, which says "not found" also when the server could not be asked. Here those are two.
 */
export async function readAccount(from: rpc.Server, address: string): Promise<Account> {
  const accountId = Keypair.fromPublicKey(address).xdrPublicKey();
  const key = xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId }));
  const { entries } = await from.getLedgerEntries(key);
  const found = entries[0]?.val;
  if (found?.type !== "account") throw new Error(`Account not found: ${address}`);
  return new Account(address, found.value.seqNum.toString());
}

/** Horizon's way to say no: it knows no such account, or no such transaction. */
export const isMissing = (err: unknown): boolean =>
  (err as { response?: { status?: number } } | null)?.response?.status === 404;

/**
 * The first answer to a question that may be asked more than once, because it changes nothing.
 * It is asked again beside the first one when that is late, and once more after that.
 *
 * A no is an answer too, such as "there is no such account". When the server could not be asked
 * and another question is still open, that one decides.
 */
export function soonest<T>(ask: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let asked = 0;
    let open = 0;
    let next: ReturnType<typeof setTimeout> | undefined;
    const finish = (settle: () => void) => {
      clearTimeout(next);
      clearTimeout(end);
      settle();
    };
    const end = setTimeout(
      () => finish(() => reject(new MergenError("unavailable"))),
      RPC_TIMEOUT_MS,
    );
    const once = async () => {
      asked += 1;
      open += 1;
      if (asked < MOST_ASKED) next = setTimeout(() => void once(), LATE_MS);
      try {
        const answer = await ask();
        finish(() => resolve(answer));
      } catch (err) {
        open -= 1;
        const isAnswer = isMissing(err) || errorFromRpc(err).reason !== "unavailable";
        if (isAnswer || open === 0) finish(() => reject(err));
      }
    };
    void once();
  });
}

/**
 * One question in Stellar's own format (JSON-RPC), and what stands in the answer as `result`.
 * Throws MergenError("unavailable") when there is none.
 */
export function askRpc(
  cfg: { rpcUrl: string; fetch?: FetchLike },
  method: string,
  params?: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  return soonest(async () => {
    const res = await requestJson(getFetch(cfg.fetch), cfg.rpcUrl, {
      method: "POST",
      body: { jsonrpc: "2.0", id: 1, method, params },
      timeoutMs: RPC_TIMEOUT_MS,
    });
    const result = res?.status === 200 && isObject(res.body) ? res.body.result : null;
    if (!isObject(result)) throw new MergenError("unavailable");
    return result;
  });
}
