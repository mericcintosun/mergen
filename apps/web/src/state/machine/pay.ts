/**
 * Paying a number: the entry, its look-up, and the tray from confirm to receipt.
 *
 * Rules kept here:
 * - Nothing is sent without a confirm step, and a change to the payment goes back to it.
 * - A failed payment is sent again only when the person says so.
 * - When the number has gone to somebody else since it was last paid from here, the confirm
 *   step says so and waits for the person to say it is right.
 */
import { CURRENCIES, NOTE_BYTES, amountFor, type Currency } from "../money";
import { clampNote, noteToSend } from "../note";
import { capDigits, cleanEntry, typeKey } from "../phone";
import { isNewNumber } from "../time";
import type { Wallet } from "../wallets/types";
import type { Event } from "./events";
import {
  DEFAULT_AMOUNT,
  MAX_AMOUNT,
  MIN_AMOUNT,
  SAMPLE_E164,
  freshPay,
  withEntry,
} from "./initial";
import { claimOf, isSending, isTurnedOff, record, setTray, tick } from "./shared";
import type {
  Familiar,
  LookupResult,
  Miss,
  Money,
  OutcomeKind,
  Payment,
  RecordInfo,
  SendFailure,
  SendStage,
  State,
  Tray,
} from "./types";

type OutcomeTray = Extract<Tray, { kind: "outcome" }>;

/** The tray that says why there is nothing to send to. */
function outcome(kind: OutcomeKind, e164: string, over: Partial<OutcomeTray> = {}): Tray {
  return {
    kind: "outcome",
    outcome: kind,
    e164,
    expiredAt: null,
    retryUntil: null,
    afterUnlink: false,
    ...over,
  };
}

/** Shows that a number cannot be paid, in the words of what the look-up found. */
function missed(state: State, e164: string, result: Miss, retryUntil: number | null): State {
  if (result.status === "none" || result.status === "invalid") {
    const afterUnlink = isTurnedOff(state, e164);
    const next = setTray(state, outcome("none", e164, { afterUnlink }));
    return afterUnlink ? tick(next, "blocked") : next;
  }
  const expiredAt = result.status === "expired" ? result.expiredAt : null;
  return setTray(state, outcome(result.status, e164, { expiredAt, retryUntil }));
}

const waitUntil = (result: LookupResult, at: number): number | null =>
  result.status === "rate_limited" ? at + result.retryAfter * 1000 : null;

/** What one payment keeps from tray to tray. */
export function paymentOf(tray: Payment): Payment {
  const { recipient, money, note, isNew, familiar, from } = tray;
  return { recipient, money, note, isNew, familiar, from };
}

/** Back to the confirm step with something changed, so nothing is sent without a new yes. */
function confirmAgain(payment: Payment, change: Partial<Payment>): Tray {
  const next = { ...paymentOf(payment), ...change };
  return { kind: "confirm", sure: next.familiar !== "someone-else", ...next };
}

/** A payment that did not go out, and why. */
function notSent(payment: Payment, reason: SendFailure, code: string = reason): Tray {
  return { kind: "failed", ...paymentOf(payment), code, reason, unknown: false, href: null };
}

/** What the payer knows about who holds the number now. See Familiar in ./types.ts. */
export function familiarity(state: State, info: RecordInfo): Familiar {
  const known = state.people[info.identifier];
  if (!known) return "first";
  if (known.mark !== info.mark) return "someone-else";
  return known.owner === info.owner ? "same" : "moved";
}

/** The wallet Pay sends from right now. */
export function payerOf(state: State): Wallet {
  const { source, passkey, connected } = state.wallets;
  if (source === "passkey" && passkey) return { kind: "passkey", ...passkey };
  if (source === "own" && connected) return { kind: "own", ...connected };
  return { kind: "test" };
}

/** What the next payment can be in: our test wallet may have no dollars, and XLM needs a rate. */
export function currenciesNow(state: State): readonly Currency[] {
  const broke = payerOf(state).kind === "test" && state.guest.dollars === false;
  return CURRENCIES.filter((currency) =>
    currency === "USDC" ? !broke : amountFor(1, "XLM", state.rates?.dollarsPer) !== null,
  );
}

function moneyFor(state: State, dollars: number, currency: Currency): Money | null {
  const amount = amountFor(dollars, currency, state.rates?.dollarsPer);
  return amount === null ? null : { dollars, currency, amount };
}

/** A payment from the person's wallet waits for that wallet; ours may still be being made. */
function firstStage(state: State, payment: Payment): SendStage {
  if (payment.from.kind !== "test") return "approve";
  return state.guest.phase === "ready" ? "signing" : "wallet";
}

function clampAmount(amount: number): number {
  if (!Number.isFinite(amount)) return DEFAULT_AMOUNT;
  return Math.min(MAX_AMOUNT, Math.max(MIN_AMOUNT, Math.round(amount)));
}

/** One event, then the rules that hold whichever case handled it. */
export function payStep(state: State, event: Event): State {
  let next = step(state, event);
  // A note belongs to the payment being written: clearing the number clears it too.
  const cleared = event.type === "KEYPAD_CLEAR" || event.type === "DIFFERENT_NUMBER";
  if (cleared && next !== state && next.pay.note !== "")
    next = { ...next, pay: { ...next.pay, note: "" } };
  // The person's own number is paid from our test wallet, as the button for it says. Another
  // one is paid from the wallet they made here.
  const { source, passkey } = next.wallets;
  if (state.pay.prefill === "own" && next.pay.prefill !== "own" && source === "test" && passkey)
    next = { ...next, wallets: { ...next.wallets, source: "passkey" } };
  return next;
}

function step(state: State, event: Event): State {
  const { pay } = state;
  const { tray } = pay;
  switch (event.type) {
    /* ----- whom to pay */
    case "TAB_CHANGED": {
      if (isSending(state)) return state;
      // Whoever goes back leaves the payment too. Its tray would stand over the other screen.
      if (event.tab !== "pay")
        return tray.kind === "closed" ? state : setTray(state, { kind: "closed" });
      // The answer from an earlier visit to Pay may be out of date: the owner may have unlinked
      // the number since, in this very tab even. "Too many tries" keeps its waiting time.
      if (state.tab === "pay") return state;
      if (pay.lookup.status !== "done" || pay.lookup.result.status === "rate_limited") return state;
      return { ...state, pay: withEntry(pay, pay.country, pay.national, pay.prefill) };
    }
    case "PAY_OWN":
    case "PAY_AGAIN": {
      const claim = claimOf(state.mine);
      if (!claim || isSending(state)) return state;
      // The button says "from our test wallet", so that is what Pay sends from.
      return {
        ...state,
        tab: "pay",
        pay: freshPay(claim.number, "own", pay.seq, pay.currency),
        wallets: { ...state.wallets, source: "test" },
      };
    }
    case "PAY_SAMPLE":
      if (isSending(state)) return state;
      return {
        ...state,
        tab: "pay",
        pay: freshPay(SAMPLE_E164, "sample", pay.seq, pay.currency),
      };
    case "KEYPAD_DIGIT": {
      if (tray.kind !== "closed") return state;
      // The first key typed over a prefilled number (the sample, the person's own) replaces it.
      const typed = pay.prefill === null ? pay.national : "";
      // A digit, or "+" at the start. "+90…" and "0090…" also choose the country.
      const entry = typeKey({ country: pay.country, national: typed }, event.digit);
      if (!entry) return state;
      return { ...state, pay: withEntry(pay, entry.country, entry.national, null) };
    }
    case "KEYPAD_BACKSPACE":
      if (pay.national.length === 0 || tray.kind !== "closed") return state;
      return { ...state, pay: withEntry(pay, pay.country, pay.national.slice(0, -1), null) };
    case "KEYPAD_CLEAR":
    case "DIFFERENT_NUMBER": {
      if (isSending(state)) return state;
      if (event.type === "KEYPAD_CLEAR" && tray.kind !== "closed") return state;
      return {
        ...state,
        pay: withEntry({ ...pay, tray: { kind: "closed" } }, pay.country, "", null),
      };
    }
    case "ENTRY_PASTED": {
      if (tray.kind !== "closed") return state;
      // Digits only; a leading "+" stays while it does not name a country yet.
      const national = capDigits(cleanEntry(event.national));
      return { ...state, pay: withEntry(pay, event.country, national, null) };
    }
    case "COUNTRY_CHANGED": {
      if (tray.kind !== "closed" || event.country === pay.country) return state;
      // Digits the person typed move to the new country. A prefilled number belongs
      // to its own country and an unfinished "+…" was naming another one: both go.
      const typed = pay.prefill === null && !pay.national.startsWith("+");
      return { ...state, pay: withEntry(pay, event.country, typed ? pay.national : "", null) };
    }
    case "LOOKUP_RESULT": {
      const { lookup } = pay;
      if (lookup.status !== "looking" || lookup.seq !== event.seq) return state; // stale
      const { e164, seq } = lookup;
      const retryUntil = waitUntil(event.result, event.at);
      return {
        ...state,
        pay: { ...pay, lookup: { status: "done", e164, seq, result: event.result, retryUntil } },
      };
    }
    case "LOOKUP_RETRY":
      if (isSending(state)) return state;
      return {
        ...state,
        pay: withEntry(
          { ...pay, tray: { kind: "closed" } },
          pay.country,
          pay.national,
          pay.prefill,
        ),
      };

    /* ----- how much, in what, with which words */
    case "AMOUNT_CHANGED":
      if (tray.kind !== "closed") return state;
      return { ...state, pay: { ...pay, amount: clampAmount(event.amount) } };
    case "NOTE_CHANGED": {
      if (tray.kind !== "closed") return state;
      const note = clampNote(event.note, NOTE_BYTES);
      return note === pay.note ? state : { ...state, pay: { ...pay, note } };
    }
    case "CURRENCY_CHOSEN": {
      const { currency } = event;
      if (tray.kind !== "closed" || pay.currency === currency) return state;
      if (!currenciesNow(state).includes(currency)) return state;
      return { ...state, pay: { ...pay, currency } };
    }

    /* ----- confirm */
    case "REVIEW": {
      const { lookup } = pay;
      if (lookup.status !== "done" || tray.kind !== "closed") return state;
      const { result } = lookup;
      if (result.status === "invalid") return state;
      // No payment is built for a number that cannot be paid.
      if (result.status !== "found") return missed(state, lookup.e164, result, lookup.retryUntil);
      const money = moneyFor(state, pay.amount, pay.currency);
      if (!money) return state;
      const { e164, record: info, destination, path } = result;
      const familiar = familiarity(state, info);
      return setTray(state, {
        kind: "confirm",
        sure: familiar !== "someone-else",
        recipient: { e164, record: info, destination, path },
        money,
        note: noteToSend(pay.note, NOTE_BYTES),
        isNew: isNewNumber(info.ownerSince, event.now),
        familiar,
        from: payerOf(state),
      });
    }
    case "PERSON_CONFIRMED":
      return tray.kind === "confirm" ? setTray(state, { ...tray, sure: true }) : state;

    /* ----- send */
    case "SEND_CONFIRMED": {
      if (tray.kind !== "confirm" || !tray.sure) return state;
      const payment = paymentOf(tray);
      return setTray(state, { kind: "sending", ...payment, stage: firstStage(state, payment) });
    }
    case "SEND_RETRY": {
      // Only ever on an explicit press: a failed payment is never resent automatically.
      if (tray.kind !== "failed") return state;
      const payment = paymentOf(tray);
      return setTray(state, { kind: "sending", ...payment, stage: firstStage(state, payment) });
    }
    case "SEND_STAGE":
      if (tray.kind !== "sending" || tray.stage === event.stage) return state;
      return setTray(state, { ...tray, stage: event.stage });
    case "SEND_STOPPED":
      // The person stopped waiting for their wallet. Nothing was submitted, and the effect
      // drops the wallet's answer if it still comes.
      if (tray.kind !== "sending" || tray.stage !== "approve") return state;
      return setTray(state, notSent(tray, "stopped"));
    case "RECIPIENT_LOST": {
      if (tray.kind !== "sending") return state;
      const { result } = event;
      const { e164 } = tray.recipient;
      const retryUntil = waitUntil(result, event.at);
      // The line under the number says what the check found, not what it said before.
      const lookup = { status: "done" as const, e164, seq: pay.seq, result, retryUntil };
      const checked: State = { ...state, pay: { ...pay, lookup } };
      return result.status === "found"
        ? setTray(checked, outcome("moved", e164))
        : missed(checked, e164, result, retryUntil);
    }
    case "SEND_SUCCEEDED": {
      if (tray.kind !== "sending") return state;
      const { hash, href } = event;
      const payment = paymentOf(tray);
      const { record: info, e164 } = payment.recipient;
      // From now on the app can tell whether this number still belongs to the same person.
      const people = {
        ...state.people,
        [info.identifier]: { mark: info.mark, owner: info.owner },
      };
      // The receipt keeps the note, and the field is empty for the next payment.
      const receipt: Tray = { kind: "receipt", ...payment, hash, href, repeat: "idle" };
      const next: State = { ...state, people, pay: { ...pay, note: "", tray: receipt } };
      // The person played the payer for their own wallet. What they have of it is the money that
      // arrives, and that is one line in Activity and not two.
      const toSelf = claimOf(state.mine)?.record.owner === info.owner;
      if (toSelf && payment.from.kind === "test") return next;
      const { money, note } = payment;
      return record(next, event.at, { kind: "sent", money, number: e164, note, href });
    }
    case "SEND_FAILED": {
      if (tray.kind !== "sending") return state;
      const payment = paymentOf(tray);
      const href = event.href ?? null;
      const next = setTray(state, {
        kind: "failed",
        ...payment,
        code: event.code,
        reason: event.reason ?? "refused",
        unknown: event.unknown,
        href,
      });
      // A refused payment sent nothing, so it leaves no row. One with no answer might
      // have gone through: it is listed, with the link that shows what happened.
      if (!event.unknown) return next;
      const { money, note, recipient } = payment;
      const number = recipient.e164;
      return record(next, event.at, { kind: "unconfirmed", money, number, note, href });
    }
    case "SEND_FROM_TEST": {
      // After the person's wallet could not pay: the same payment from our test wallet.
      if (tray.kind !== "failed" || tray.from.kind === "test" || tray.unknown) return state;
      const next: State = { ...state, wallets: { ...state.wallets, source: "test" } };
      const { dollars, currency } = tray.money;
      const usable = currenciesNow(next).includes(currency) ? currency : "XLM";
      const money = moneyFor(next, dollars, usable);
      if (!money) return state;
      const isNew = isNewNumber(tray.recipient.record.ownerSince, event.now);
      return setTray(next, confirmAgain(tray, { from: { kind: "test" }, isNew, money }));
    }
    case "SEND_IN_XLM": {
      if (tray.kind !== "failed" || tray.unknown || tray.money.currency === "XLM") return state;
      const money = moneyFor(state, tray.money.dollars, "XLM");
      if (!money) return state;
      const next: State = { ...state, pay: { ...pay, currency: "XLM" } };
      return setTray(next, confirmAgain(tray, { money }));
    }
    case "TRAY_CLOSED":
      if (tray.kind === "closed" || isSending(state)) return state;
      return setTray(state, { kind: "closed" });

    /* ----- repeat */
    case "REPEAT_REQUESTED":
      if (tray.kind !== "receipt" || (tray.repeat !== "idle" && tray.repeat !== "failed"))
        return state;
      return setTray(state, { ...tray, repeat: "asking" });
    case "ORDER_MADE": {
      const { order } = event;
      // The list may have been read since Stellar took it, and then it is there already.
      const others = state.orders.filter(({ id }) => id !== order.id);
      const next: State = { ...state, orders: [order, ...others] };
      return tray.kind === "receipt" ? setTray(next, { ...tray, repeat: "done", order }) : next;
    }
    case "ORDER_FAILED":
      return tray.kind === "receipt" ? setTray(state, { ...tray, repeat: "failed" }) : state;

    /* ----- our test wallet, which a payment may be waiting for */
    case "GUEST_READY": {
      const guest = {
        phase: "ready" as const,
        owner: event.owner,
        payer: event.payer,
        dollars: event.dollars,
      };
      let next: State = { ...state, guest };
      if (tray.kind === "sending" && tray.stage === "wallet") {
        // A wallet with no dollars cannot send any: nothing was built yet.
        const broke = tray.money.currency === "USDC" && !event.dollars;
        next = setTray(next, broke ? notSent(tray, "no_dollars") : { ...tray, stage: "signing" });
      }
      return usableCurrency(next);
    }
    case "GUEST_FAILED": {
      const next: State = { ...state, guest: { ...state.guest, phase: "failed" } };
      // A payment from the person's own wallet does not need our test wallet: it goes on.
      return tray.kind === "sending" && tray.from.kind === "test"
        ? setTray(next, notSent(tray, "refused", "funding"))
        : next;
    }
    case "RATES_READ":
      return usableCurrency({ ...state, rates: event.rates });
    default:
      return state;
  }
}

/** What was chosen and cannot be paid any more falls back to what can. */
function usableCurrency(state: State): State {
  const usable = currenciesNow(state);
  if (usable.includes(state.pay.currency) || usable.length === 0) return state;
  return { ...state, pay: { ...state.pay, currency: usable[0]! } };
}
