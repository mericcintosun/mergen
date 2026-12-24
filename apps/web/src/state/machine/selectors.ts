/** Questions the screens ask about the state. */
import { CURRENCIES, fromUnits, type Currency } from "../money";
import { hasEnded } from "../time";
import type { Wallet } from "../wallets/types";
import { currenciesNow } from "./pay";
import { claimOf } from "./shared";
import {
  GUIDE_STEPS,
  type GuideStep,
  type Login,
  type Mine,
  type RecordInfo,
  type SendFailure,
  type StandingOrder,
  type State,
} from "./types";

export type SetupStep = "wallet" | "number" | "link";
export type StepState = "waiting" | "active" | "done" | "error";

const STEP_OF: Record<Extract<Mine, { kind: "setup" }>["stage"], SetupStep> = {
  wallet: "wallet",
  money: "wallet",
  making: "wallet",
  number: "number",
  proof: "number",
  confirm: "link",
  approve: "link",
  linking: "link",
};
const ORDER: readonly SetupStep[] = ["wallet", "number", "link"];

/**
 * The three steps of setting up, as they stand. `wallet` is the one the person has before they
 * start: they came back to it, and it had no number yet.
 */
export function setupSteps(mine: Mine, wallet: Wallet | null = null): Record<SetupStep, StepState> {
  const steps: Record<SetupStep, StepState> = {
    wallet: wallet ? "done" : "waiting",
    number: "waiting",
    link: "waiting",
  };
  if (mine.kind !== "setup") return steps;
  const current = ORDER.indexOf(STEP_OF[mine.stage]);
  ORDER.forEach((step, i) => {
    if (i < current) steps[step] = "done";
    else if (i === current) steps[step] = mine.error ? "error" : "active";
  });
  return steps;
}

/** The wallet that "Start" goes on with, on the first screen. */
export function walletBefore({ mine, wallets }: State): Wallet | null {
  return mine.kind === "start" && wallets.passkey ? { kind: "passkey", ...wallets.passkey } : null;
}

/** The next thing in the guide worth trying, or null when all of it was. */
export function guideNext(state: State): GuideStep | null {
  return GUIDE_STEPS.find((step) => !state.guide.done[step]) ?? null;
}

/**
 * Whose login stands behind this record: Telegram's own signature, or the practice login, which
 * signs with a key that everybody knows. Null for a made-up number of ours: our number service
 * vouches for those, and nobody else knows them.
 */
export function loginBehind({ telegram, practice }: State, { attester }: RecordInfo): Login | null {
  // A record that does not say who vouched for it has no login behind it.
  if (!attester) return null;
  if (attester === telegram) return "telegram";
  return attester === practice ? "practice" : null;
}

/** Whether a record is the one of the person's own number. */
export function isMine({ mine }: State, { identifier }: RecordInfo): boolean {
  return claimOf(mine)?.record.identifier === identifier;
}

/**
 * From when money counts as sent to the number: since the number leads to this wallet. Keeping a
 * link for longer dates it anew, and what arrived just before that must still be found.
 */
export function linkedSince({ claimedAt, ownerSince }: RecordInfo): string {
  return Date.parse(ownerSince) < Date.parse(claimedAt) ? ownerSince : claimedAt;
}

/** Review is enabled only once a lookup has finished with a reviewable result. */
export function canReview(state: State): boolean {
  const { lookup, tray } = state.pay;
  return tray.kind === "closed" && lookup.status === "done" && lookup.result.status !== "invalid";
}

/** What will become of the next payment of an order, as far as anybody can tell now. */
export interface Outlook {
  /** When it is due, or since when it has been. */
  at: number;
  due: boolean;
  /** Payments still to come, without the ones that were missed. None when nothing goes out. */
  left: number;
  /**
   * What the person should know about it, or null when it is on its way as planned:
   * - "goes": it is due, and nothing about the number is in its way;
   * - "endsBefore": the link ends before the payment is due;
   * - "ended": the link has ended, and the payment is not due yet;
   * - "waits": it is due and cannot go out, because the link has ended;
   * - "off" and "someoneElse": nothing goes out any more;
   * - "over": the last payment has waited too long as well.
   * `day` is the end of the link, or the last moment that the payment can wait for.
   */
  note:
    | { what: "goes" | "ended" | "off" | "someoneElse" | "over" }
    | { what: "endsBefore" | "waits"; day: number }
    | null;
}

/**
 * The same sums as the contract's own (contracts/mandate, `run`): a payment can be made until the
 * one after it is due. Then it is skipped, and not made up for.
 */
export function outlookOf(order: StandingOrder, now: number): Outlook {
  const every = order.everySeconds * 1000;
  const planned = Date.parse(order.nextAt);
  const skipped = Math.max(0, Math.floor((now - planned) / every));
  const at = planned + skipped * every;
  const due = now >= at;
  const left = order.left - skipped;
  const { link } = order;
  const never = (what: "off" | "someoneElse" | "over") => ({ at, due, left: 0, note: { what } });
  if (left <= 0) return never("over");
  if (link?.state === "off") return never("off");
  if (link?.state === "someone-else") return never("someoneElse");

  const note = (): Outlook["note"] => {
    if (!link) return null;
    if (link.state === "ended" || hasEnded(link.until, now))
      return due ? { what: "waits", day: at + every } : { what: "ended" };
    if (due) return { what: "goes" };
    return hasEnded(link.until, at) ? { what: "endsBefore", day: Date.parse(link.until) } : null;
  };
  return { at, due, left, note: note() };
}

/** What arrived, for the currencies that did: the usual one first. Never empty. */
export function incomingTotals(state: State): Array<{ currency: Currency; amount: number }> {
  const all = CURRENCIES.map((currency) => ({
    currency,
    amount: fromUnits(state.incoming.totals[currency]),
  }));
  const some = all.filter((total) => total.amount > 0);
  return some.length > 0 ? some : all.slice(0, 1);
}

/** What the wallet holds, in dollars at the live rate. Null while a part of it is not known. */
export function balanceInDollars(state: State): number | null {
  const { balance, rates } = state;
  if (!balance) return null;
  const xlm = rates?.dollarsPer.XLM;
  if (xlm === undefined) return null;
  return balance.USDC + balance.XLM * xlm;
}

/** After these the wallet that was asked cannot pay as it is. */
const ANOTHER_WALLET: ReadonlySet<SendFailure> = new Set(["no_funds", "not_enough", "changed"]);
/** After these the payment cannot be made in dollars. */
const ANOTHER_CURRENCY: ReadonlySet<SendFailure> = new Set(["no_line", "no_dollars"]);

/**
 * What helps after a payment that did not go through: the same one from our test wallet or in
 * XLM, a look at the new rate, the same again, or nothing. Only what can really be done now.
 */
export function afterFailure(state: State): "test" | "xlm" | "review" | "retry" | null {
  const { tray } = state.pay;
  if (tray.kind !== "failed") return null;
  if (tray.from.kind !== "test" && ANOTHER_WALLET.has(tray.reason)) {
    const ours: State = { ...state, wallets: { ...state.wallets, source: "test" } };
    return currenciesNow(ours).length > 0 ? "test" : null;
  }
  if (ANOTHER_CURRENCY.has(tray.reason)) return currenciesNow(state).includes("XLM") ? "xlm" : null;
  return tray.reason === "rate_moved" ? "review" : "retry";
}
