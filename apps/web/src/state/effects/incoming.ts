/**
 * Money that arrives for the linked number: a live stream, with a poll beside it. Both report
 * the same payments; the reducer drops one it has already seen. A smart wallet has the poll
 * alone, and it is asked of the contracts (smart.ts).
 */
import type { IncomingPaymentSummary } from "@mergenpay/sdk";
import { claimOf, linkedSince } from "../machine";
import type { Currency } from "../money";
import { isSmartAddress } from "../wallets/types";
import type { Shared } from "./context";
import type { SmartEffects } from "./smart";

/** A note that could not be read is asked for again on this many later polls. */
const NOTE_RETRIES = 2;

export function createIncomingEffects(shared: Shared, smart: SmartEffects) {
  const { dispatch, getState, config, sdk, now, horizon, txHref } = shared;
  /** What to report besides XLM, and the contract whose payments carry a note. */
  const wanted = config.pay;
  let inflight = false;
  /** Payments whose note could not be read yet, with the number of tries so far. */
  const noteMisses = new Map<string, number>();

  function arrived(
    account: string,
    p: IncomingPaymentSummary,
    memo: string | null,
    via: "stream" | "poll",
  ): void {
    const { id, hash, from, amount, at } = p;
    // What the wallet trades with itself, as for its first test dollars, did not arrive.
    if (from === account) return;
    // The SDK reports only XLM and the assets it was asked for.
    const currency = p.asset as Currency;
    const payment = { id, hash, from, amount, currency, at, memo };
    dispatch({ type: "PAYMENT_ARRIVED", payment, via, href: txHref(hash), at: now() });
  }

  /**
   * Watches payments into the owner's account (Horizon stream through the SDK).
   * Returns stop(). The store also calls pollOnce() every 4 s while a link exists,
   * because the stream alone does not always deliver in the browser build.
   */
  function startWatcher(account: string): () => void {
    if (isSmartAddress(account)) {
      // Whoever starts over and opens the same wallet has an empty list, in the same visit.
      smart.forget(account);
      return () => undefined;
    }
    dispatch({ type: "WATCHER_STATUS", status: "live" });
    let stopped = false;
    const stop = sdk.watchPayments({
      horizon: horizon(),
      account,
      ...wanted,
      onPayment: (p) => {
        if (!stopped) arrived(account, p, p.memo, "stream");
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
   * A payment through the pay contract comes with its note. The list does not carry the
   * note of a plain one, so that is read with one more request.
   */
  async function pollOnce(account: string, sinceIso: string): Promise<void> {
    if (inflight) return;
    inflight = true;
    const since = Date.parse(sinceIso);
    try {
      const server = horizon();
      const payments = isSmartAddress(account)
        ? await smart.payments(account, sinceIso)
        : await sdk.recentIncomingPayments({ horizon: server, account, ...wanted });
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
        // The number may be off, or lead elsewhere, by the time that the note was read.
        const record = claimOf(getState().mine)?.record;
        if (!record || linkedSince(record) !== sinceIso) return;
        arrived(account, p, memo, "poll");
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
