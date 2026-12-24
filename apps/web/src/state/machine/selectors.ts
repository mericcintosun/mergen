/** Questions the screens ask about the state. */
import { CURRENCIES, fromUnits, type Currency } from "../money";
import type { Wallet } from "../wallets/types";
import { currenciesNow } from "./pay";
import { claimOf } from "./shared";
import {
  GUIDE_STEPS,
  type GuideStep,
  type Mine,
  type RecordInfo,
  type SendFailure,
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
 * Whether Telegram's own signature stands behind this record. Never for a made-up number: our
 * number service vouches for those, and nobody else knows them.
 */
export function confirmedByTelegram({ telegram }: State, { attester }: RecordInfo): boolean {
  return telegram !== null && attester === telegram;
}

/** Whether a record is the one of the person's own number. */
export function isMine({ mine }: State, { identifier }: RecordInfo): boolean {
  return claimOf(mine)?.record.identifier === identifier;
}

/** Review is enabled only once a lookup has finished with a reviewable result. */
export function canReview(state: State): boolean {
  const { lookup, tray } = state.pay;
  return tray.kind === "closed" && lookup.status === "done" && lookup.result.status !== "invalid";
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
