/**
 * Money that arrives for the linked number: a live stream, with a poll beside it. Both report
 * the same payments; the reducer drops one it has already seen.
 */
import { claimOf } from "../machine";
import type { Shared } from "./context";

/** A note that could not be read is asked for again on this many later polls. */
const NOTE_RETRIES = 2;

export function createIncomingEffects({ dispatch, getState, sdk, now, horizon, txHref }: Shared) {
  let inflight = false;
  /** Payments whose note could not be read yet, with the number of tries so far. */
  const noteMisses = new Map<string, number>();

  /**
   * Watches payments into the owner's account (Horizon stream through the SDK).
   * Returns stop(). The store also calls pollOnce() every 4 s while a link exists,
   * because the stream alone does not always deliver in the browser build.
   */
  function startWatcher(account: string): () => void {
    dispatch({ type: "WATCHER_STATUS", status: "live" });
    let stopped = false;
    const stop = sdk.watchPayments({
      horizon: horizon(),
      account,
      onPayment: ({ id, hash, from, amount, at, memo }) => {
        if (stopped) return;
        dispatch({
          type: "PAYMENT_ARRIVED",
          payment: { id, hash, from, amount, at, memo },
          via: "stream",
          href: txHref(hash),
          at: now(),
        });
      },
      onError: () => {
        if (stopped) return;
        if (getState().incoming.watcher === "live")
          dispatch({ type: "WATCHER_STATUS", status: "polling" });
      },
    });
    return () => {
      stopped = true;
      stop();
    };
  }

  /**
   * One poll of the owner's recent payments since the link was made. Sets polling or offline.
   * The list itself carries no notes, which keeps it small; the note of a payment
   * this tab has not seen yet is read with one more request.
   */
  async function pollOnce(account: string, sinceIso: string): Promise<void> {
    if (inflight) return;
    inflight = true;
    const since = Date.parse(sinceIso);
    try {
      const server = horizon();
      const payments = await sdk.recentIncomingPayments({ horizon: server, account });
      for (const p of payments) {
        if (!Number.isNaN(since) && Date.parse(p.at) < since) continue;
        if (getState().incoming.items.some((item) => item.id === p.id)) continue;
        let memo = p.memo ?? null;
        if (p.memo === undefined) {
          try {
            memo = await sdk.readPaymentMemo(server, p.hash);
            noteMisses.delete(p.id);
          } catch {
            // The payment is real either way. Ask for its note again on the next polls
            // (later payments wait, so the order holds), then show it without one.
            const misses = (noteMisses.get(p.id) ?? 0) + 1;
            if (misses <= NOTE_RETRIES) {
              noteMisses.set(p.id, misses);
              break;
            }
            noteMisses.delete(p.id);
          }
        }
        // The link may have ended while the note was being read.
        if (claimOf(getState().mine)?.record.claimedAt !== sinceIso) return;
        dispatch({
          type: "PAYMENT_ARRIVED",
          payment: { id: p.id, hash: p.hash, from: p.from, amount: p.amount, at: p.at, memo },
          via: "poll",
          href: txHref(p.hash),
          at: now(),
        });
      }
      if (getState().incoming.watcher !== "live")
        dispatch({ type: "WATCHER_STATUS", status: "polling" });
    } catch {
      if (getState().incoming.watcher !== "live")
        dispatch({ type: "WATCHER_STATUS", status: "offline" });
    } finally {
      inflight = false;
    }
  }

  return { startWatcher, pollOnce };
}
