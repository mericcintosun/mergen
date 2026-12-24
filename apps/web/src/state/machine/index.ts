/**
 * The state of the app: a pure reducer over every screen and tray.
 *
 * Every press and every effect result is an event. The event goes through four parts in turn,
 * and each answers only for what is its own: the person's number, paying, the wallets, and
 * what is read from the network. Nothing here waits, fetches or fakes progress.
 */
import type { Event } from "./events";
import { numberStep } from "./number";
import { payStep } from "./pay";
import type { State } from "./types";
import { walletsStep } from "./wallets";
import { worldStep } from "./world";

const PARTS = [numberStep, payStep, walletsStep, worldStep];

export function reducer(state: State, event: Event): State {
  return PARTS.reduce((next, part) => part(next, event), state);
}

export type { Event, IncomingPaymentEvent } from "./events";
export {
  DEFAULT_AMOUNT,
  MAX_AMOUNT,
  MIN_AMOUNT,
  REPEAT_EVERY_SECONDS,
  REPEAT_TIMES,
  SAMPLE_E164,
  createInitialState,
} from "./initial";
export { currenciesNow, familiarity, payerOf } from "./pay";
export {
  afterFailure,
  balanceInDollars,
  canReview,
  guideChanges,
  guideNext,
  hasMoved,
  hasTabs,
  incomingTotals,
  isMine,
  isOn,
  linkedSince,
  loginBehind,
  newsOf,
  outlookOf,
  payersBalance,
  setupSteps,
  walletBefore,
  type Outlook,
  type SetupStep,
  type StepState,
} from "./selectors";
export { claimOf, isChanging, isSending, isTrying, isTurnedOff } from "./shared";
export * from "./types";
