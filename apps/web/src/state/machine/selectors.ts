/** Questions the screens ask about the state. */
import { CURRENCIES, fromUnits, type Currency } from "../money";
import { hasEnded } from "../time";
import type { Wallet } from "../wallets/types";
import { currenciesNow } from "./pay";
import { claimOf } from "./shared";
import {
  GUIDE_STEPS,
  type ActivityItem,
  type Balance,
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

/**
 * Whether there is more to see than the first screen. Without a number and a wallet that is open
 * there is not. Somebody who came back to their wallet has payments to look at, and perhaps ones
 * that go out every month, also while it has no number.
 */
export function hasTabs({ tab, mine, wallets }: State): boolean {
  if (tab !== "mine") return true;
  if (mine.kind === "start") return wallets.passkey !== null;
  if (mine.kind === "setup") return mine.tabs ?? false;
  return mine.kind !== "locked" && mine.kind !== "recall";
}

/** For how long it is news that money arrived. */
const NEWS_MS = 10 * 60 * 1000;

/**
 * What the line under the number is about: money that arrived a moment ago, or the change of
 * wallets. Null when neither is the last thing that happened to the number in this visit.
 */
export function newsOf(
  { mine, activity }: State,
  now: number,
): Extract<ActivityItem, { kind: "received" | "moved" }> | null {
  const number = claimOf(mine)?.number;
  for (const item of activity) {
    if (item.kind === "received") return now - item.at < NEWS_MS ? item : null;
    if (item.kind === "moved") return item.number === number ? item : null;
    if (item.kind === "linked" || item.kind === "unlinked") return null;
  }
  return null;
}

/**
 * Whether the number came to its wallet from another one in this visit. The money did not come
 * along. Linked anew after that, it is with a wallet that the person chose for it.
 */
export function hasMoved({ mine, activity }: State): boolean {
  const number = claimOf(mine)?.number;
  const last = activity.find(
    (item) => (item.kind === "moved" || item.kind === "linked") && item.number === number,
  );
  return last?.kind === "moved";
}

/** The next thing in the guide worth trying, or null when all of it was. */
export function guideNext(state: State): GuideStep | null {
  return GUIDE_STEPS.find((step) => !state.guide.done[step]) ?? null;
}

/**
 * Whether the change that is under way is the one that the guide's button starts. How it goes is
 * then said in the place of that button, where the person looks, and not a second time under the
 * number.
 */
export function guideChanges(state: State): boolean {
  const { mine, guide } = state;
  const next = guideNext(state);
  return (
    !guide.hidden &&
    ((mine.kind === "moving" && next === "move") ||
      (mine.kind === "unlinking" && next === "unlink"))
  );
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

/**
 * Whether the number leads to the person's wallet right now, as far as this page can tell. Not
 * once its link has ended, and not after a try to link it again found somebody else at it.
 */
export function isOn(mine: Mine, now: number): boolean {
  const claim = mine.kind === "unlinked" ? null : claimOf(mine);
  if (!claim || hasEnded(claim.record.expiresAt, now)) return false;
  return mine.kind !== "linked" || mine.problem?.reason !== "taken";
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
   * - "mayEnd": the link ends within the day that the payment may take to go out;
   * - "ended": the link has ended, and the payment is not due yet;
   * - "waits": it is due and cannot go out, because the link has ended;
   * - "noMoney": it is due and cannot go out, because the wallet that pays has too little;
   * - "off" and "someoneElse": nothing goes out any more;
   * - "over": the last payment has waited too long as well.
   * `day` is the end of the link, or the last moment that the payment can wait for.
   */
  note:
    | { what: "goes" | "ended" | "off" | "someoneElse" | "over" }
    | { what: "endsBefore" | "mayEnd" | "waits" | "noMoney"; day: number }
    | null;
}

/**
 * A payment that is due goes out within a day, and not in the same moment: a job looks twice a day
 * (scripts/chain-orders.mjs).
 */
const GOES_OUT_WITHIN_MS = 24 * 60 * 60 * 1000;

/**
 * What is in the wallet made here, which is the one that pays every order. Null while nobody
 * knows: this page reads the balance of the wallet behind the number, and that can be another.
 */
export function payersBalance({ mine, wallets, balance }: State): Balance | null {
  const behind = claimOf(mine)?.record.owner;
  return !behind || behind === wallets.passkey?.address ? balance : null;
}

/**
 * The same sums as the contract's own (contracts/mandate, `run`): a payment can be made until the
 * one after it is due. Then it is skipped, and not made up for. `held` is what the wallet that
 * pays has, as far as that is known.
 */
export function outlookOf(order: StandingOrder, now: number, held: Balance | null = null): Outlook {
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
    const day = Date.parse(link.until);
    if (hasEnded(link.until, at)) return { what: "endsBefore", day };
    // Only too little is certain. A wallet has to keep some XLM, so just enough may not do.
    if (due && held && held[order.currency] < Number(order.amount))
      return { what: "noMoney", day: at + every };
    if (hasEnded(link.until, Math.max(at, now) + GOES_OUT_WITHIN_MS))
      return { what: "mayEnd", day };
    return due ? { what: "goes" } : null;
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
