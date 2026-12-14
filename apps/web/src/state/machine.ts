/**
 * The Mergen app state: a pure reducer over every screen and tray.
 *
 * Every user action and every effect result is an event. Steps advance only on
 * real results reported by src/state/effects.ts; nothing here fakes progress.
 * Errors keep what was already done.
 *
 * Privacy: the phone number lives only in this in-memory state. It is never put
 * in the URL, the page title, any storage or a cookie, and never logged. Guest
 * secret keys are never in this state: only their public keys (see key-vault.ts).
 *
 * Honesty: where a link is kept depends on the build (lib/link-store.ts), and
 * "About this demo" in the menu says which, in plain words.
 */
import {
  capDigits,
  cleanEntry,
  entryToE164,
  splitE164,
  typeKey,
  DEFAULT_COUNTRY,
  type CountryCode,
} from "./phone";
import { PLAIN_TERMS, fromUnits, toUnits, type Currency, type PayTerms } from "./money";
import { clampNote, noteToSend, receivedNote } from "./note";
import { isNewNumber } from "./time";
import type { ConnectedWallet, WalletFailure, WalletOption, WalletPurpose } from "./wallets";

/* ------------------------------------------------------------------ types */

export type Tab = "mine" | "pay" | "activity";
export type StepState = "pending" | "active" | "done" | "error";
export type LookupPath = "blind" | "server";

/** The fields of the record this app reads (a subset of RecordView in @mergen/core). */
export interface RecordInfo {
  identifier: string;
  owner: string;
  source: string;
  claimedAt: string;
  ownerSince: string;
  expiresAt: string;
}

export type GuestPhase = "idle" | "keys" | "funding" | "ready" | "failed";

/** Public side of the two guest keys. The secrets stay in key-vault.ts. */
export interface Guest {
  phase: GuestPhase;
  keysMade: boolean;
  owner: string | null;
  payer: string | null;
  fundingHash: string | null;
  fundingHref: string | null;
  /** Whether our test wallet got test dollars. Null while it is not known. */
  dollars: boolean | null;
}

export interface Claim {
  number: string;
  record: RecordInfo;
  /** The person's own wallet when the number is linked to it, null for our demo wallet. */
  wallet: ConnectedWallet | null;
}

/** Why a person's own wallet did not approve something. */
export type WalletRefusal =
  /** The person said no in their wallet. */
  | "cancelled"
  | "no_answer"
  | "wrong_network"
  /** The wallet approved with another account than the one it gave access to. */
  | "other_account"
  /** The wallet sent back something else than what it was asked to approve. */
  | "changed"
  | "wallet_failed";

/**
 * Where the person's own wallet is while a number is linked to it or unlinked from it:
 * - "money": it is new to the test network and is being given free test money;
 * - "approve": it has been asked and has not answered yet;
 * - "writing": everything else.
 */
export type OwnerStage = "money" | "approve" | "writing";

export type ClaimFailure =
  | "pool_exhausted"
  | "rate_limited"
  | "bad_signature"
  | "unavailable"
  /** The connection dropped after the link was sent: it may have worked. A retry checks first. */
  | "unconfirmed"
  /** The free test money for the person's own wallet did not arrive. */
  | "no_money"
  /** The person's own wallet cannot pay for a link. */
  | "low_funds"
  /** The person stopped waiting here before their wallet answered. */
  | "stopped"
  | WalletRefusal;

export type RevokeFailure =
  | "failed"
  /** The unlink was sent and nobody could say how it ended: it may be unlinked. */
  | "unknown"
  | "stopped"
  | WalletRefusal;

export type ClaimError =
  { step: "funding" } | { step: "writing"; reason: ClaimFailure; retryUntil: number | null };

export type ReaderId = "thisApp" | "walletLookup";
export type ReaderStatus = "checking" | "found" | "not-found" | "error";
export interface Reader {
  id: ReaderId;
  status: ReaderStatus;
}

export type Mine =
  | { kind: "take" }
  /** wallet: the person's own wallet that the number is being linked to, null for ours. */
  | {
      kind: "claiming";
      wallet: ConnectedWallet | null;
      stage: OwnerStage;
      writing: StepState;
      error: ClaimError | null;
    }
  /** revokeError: why the last try to unlink did not work, if there was one. */
  | { kind: "claimed"; claim: Claim; revokeError: RevokeFailure | null }
  | { kind: "revoking"; claim: Claim; stage: OwnerStage }
  | { kind: "revoked"; claim: Claim; revokedAt: string; readers: Reader[] };

/** What a lookup returned, mirrored from ResolveResult in @mergen/sdk. */
export type LookupResult =
  | { status: "found"; path: LookupPath; e164: string; record: RecordInfo; destination: string }
  | { status: "none" | "conflict" | "invalid"; path: LookupPath }
  | { status: "expired"; path: LookupPath; expiredAt: string }
  | { status: "rate_limited"; retryAfter: number }
  | { status: "unavailable" };

export type Lookup =
  | { status: "incomplete" }
  | { status: "looking"; e164: string; seq: number }
  | { status: "done"; e164: string; seq: number; result: LookupResult; retryUntil: number | null };

export interface Recipient {
  e164: string;
  record: RecordInfo;
  destination: string;
  path: LookupPath;
}

export type OutcomeKind =
  | "none"
  | "expired"
  | "conflict"
  | "rate_limited"
  | "unavailable"
  /** The number leads to another wallet than the one the person confirmed. */
  | "moved";

/** A look-up whose answer is not "found": there is nobody to pay. */
type Miss = Exclude<LookupResult, { status: "found" }>;

/**
 * What every tray of one payment carries from confirm to receipt.
 * note: the trimmed note that travels with the payment, in public, or null.
 * isNew: the number was linked under 7 days ago, so the confirm step adds one caution line.
 * wallet: the person's own wallet when the payment is sent from it, null for our test wallet.
 */
interface Payment {
  recipient: Recipient;
  amount: number;
  currency: Currency;
  note: string | null;
  isNew: boolean;
  wallet: ConnectedWallet | null;
}

/**
 * Where a payment being sent is:
 * - "wallet": our test wallet is still being made;
 * - "approve": the person's own wallet has been asked and has not answered yet;
 * - "signing": the payment is signed and on its way to the network.
 */
export type SendStage = "wallet" | "approve" | "signing";

/**
 * Why a payment was not sent, where the app can tell. Each has its own sentence.
 * "refused" is every other definite failure.
 */
export type SendFailure =
  | "refused"
  /** The person stopped waiting here before the wallet answered. */
  | "stopped"
  /** The wallet has no account on the test network. */
  | "no_funds"
  | "not_enough"
  /** The person being paid cannot receive dollars yet. */
  | "no_line"
  /** Our test wallet got no test dollars: nobody was selling any. */
  | "no_dollars"
  | WalletRefusal;

export type Tray =
  | { kind: "closed" }
  | ({ kind: "confirm" } & Payment)
  | ({ kind: "sending"; stage: SendStage } & Payment)
  | ({ kind: "receipt"; hash: string; href: string } & Payment)
  /**
   * unknown: the submit result is not known, so the copy must not say "Nothing was sent".
   * href: the payment's page on the explorer when one was submitted, else null.
   */
  | ({
      kind: "failed";
      code: string;
      reason: SendFailure;
      unknown: boolean;
      href: string | null;
    } & Payment)
  | {
      kind: "outcome";
      outcome: OutcomeKind;
      e164: string;
      expiredAt: string | null;
      retryUntil: number | null;
      afterRevoke: boolean;
      nothingSent: true;
    };

export type Prefill = "sample" | "own" | null;

export interface Pay {
  country: CountryCode;
  national: string;
  prefill: Prefill;
  amount: number;
  currency: Currency;
  /** The note as typed, never over the limit in State.terms (see note.ts). It is public. */
  note: string;
  lookup: Lookup;
  tray: Tray;
  seq: number;
}

/** Where the money for a payment comes from: our test wallet, or the person's own. */
export type Source = "test" | "own";

export type WalletSearch =
  | { status: "idle" }
  | { status: "looking" }
  /** An empty list means no wallet was found in this browser. */
  | { status: "done"; wallets: WalletOption[] }
  /** The wallet list could not be loaded at all. */
  | { status: "failed" };

export type WalletAsk =
  | { status: "idle" }
  | { status: "asking"; wallet: WalletOption }
  | { status: "failed"; wallet: WalletOption; reason: WalletFailure };

export interface Wallets {
  /** What Pay sends from. It is "own" only while a wallet is connected. */
  source: Source;
  /** The person's wallet, once it has given access. In memory only; the address is never shown. */
  connected: ConnectedWallet | null;
  search: WalletSearch;
  ask: WalletAsk;
}

export type TrailView = "expanded" | "collapsed" | "hidden";
export interface Trail {
  done: [boolean, boolean, boolean, boolean];
  view: TrailView;
}

export type WatcherStatus = "idle" | "live" | "polling" | "offline";

export interface IncomingItem {
  id: string;
  hash: string;
  from: string;
  amount: string;
  currency: Currency;
  at: string;
  href: string;
  fromTestWallet: boolean;
  /** The payer's public note, cleaned for display (see receivedNote), or null. */
  note: string | null;
}

export interface Incoming {
  items: IncomingItem[];
  /** What arrived in each currency, in its smallest unit. */
  totals: Record<Currency, number>;
  watcher: WatcherStatus;
  lastArrivedId: string | null;
}

/**
 * One thing that happened in this visit, as the Activity tab lists it. Only a real
 * result makes an item: money that moved, or a number that was linked or unlinked.
 * A payment that was refused leaves none, because nothing was sent.
 */
export type ActivityItem = { id: number; at: number } & (
  | { kind: "received"; amount: string; currency: Currency; note: string | null; href: string }
  | {
      kind: "sent";
      amount: number;
      currency: Currency;
      number: string;
      note: string | null;
      href: string;
    }
  /** Submitted, but the answer never came back: it may or may not have gone through. */
  | {
      kind: "unconfirmed";
      amount: number;
      currency: Currency;
      number: string;
      note: string | null;
      href: string | null;
    }
  /** href: the link's page on the explorer when it was saved on Stellar, else null. */
  | { kind: "linked"; number: string; href: string | null }
  | { kind: "unlinked"; number: string; href: string | null }
);

type NewActivity = ActivityItem extends infer Item
  ? Item extends unknown
    ? Omit<Item, "id" | "at">
    : never
  : never;

export interface State {
  /** What payments can do in this build. It never changes while the app runs. */
  terms: PayTerms;
  tab: Tab;
  guest: Guest;
  mine: Mine;
  pay: Pay;
  wallets: Wallets;
  trail: Trail;
  incoming: Incoming;
  /** Newest first. In memory only, like everything else here: closing the page clears it. */
  activity: ActivityItem[];
  nextId: number;
}

export interface IncomingPaymentEvent {
  id: string;
  hash: string;
  from: string;
  amount: string;
  currency: Currency;
  at: string;
  /** The words that came with it, exactly as the network returned them, or null. */
  memo: string | null;
}

export type Event =
  // user actions
  | { type: "TAB_CHANGED"; tab: Tab }
  /** wallet: the person's own wallet to link the number to. Left out, it is our demo wallet. */
  | { type: "TAKE_NUMBER"; wallet?: ConnectedWallet }
  | { type: "CLAIM_RETRY" }
  /** Back to the first screen after linking did not work. */
  | { type: "CLAIM_LEFT" }
  | { type: "PAY_OWN" }
  | { type: "PAY_SAMPLE" }
  | { type: "KEYPAD_DIGIT"; digit: string }
  | { type: "KEYPAD_BACKSPACE" }
  | { type: "KEYPAD_CLEAR" }
  | { type: "ENTRY_PASTED"; country: CountryCode; national: string }
  | { type: "COUNTRY_CHANGED"; country: CountryCode }
  | { type: "AMOUNT_CHANGED"; amount: number }
  | { type: "NOTE_CHANGED"; note: string }
  | { type: "CURRENCY_CHOSEN"; currency: Currency }
  | { type: "SOURCE_CHOSEN"; source: Source }
  | { type: "WALLET_ASK_LEFT" }
  | { type: "REVIEW"; now: number }
  | { type: "SEND_CONFIRMED" }
  | { type: "SEND_RETRY" }
  | { type: "SEND_STOPPED"; at: number }
  | { type: "SEND_FROM_TEST"; now: number }
  /** After a payment in dollars could not be made: the same payment in XLM, to be confirmed. */
  | { type: "SEND_IN_XLM" }
  | { type: "TRAY_CLOSED" }
  | { type: "DIFFERENT_NUMBER" }
  | { type: "LOOKUP_RETRY" }
  | { type: "REVOKE_REQUESTED" }
  | { type: "REVOKE_RETRY" }
  | { type: "PAY_AGAIN" }
  | { type: "TRAIL_EXPANDED" }
  | { type: "TRAIL_COLLAPSED" }
  | { type: "TRAIL_HIDDEN" }
  | { type: "TRAIL_SHOWN" }
  | { type: "TRAIL_RESTARTED" }
  | { type: "START_OVER" }
  // effect results
  | { type: "GUEST_STEP"; step: "keys" | "funding"; at: number }
  | {
      type: "GUEST_READY";
      owner: string;
      payer: string;
      fundingHash: string;
      fundingHref: string;
      dollars: boolean;
      at: number;
    }
  | { type: "GUEST_FAILED"; at: number }
  | { type: "CLAIM_WRITING" }
  | { type: "OWNER_STAGE"; stage: OwnerStage }
  | { type: "OWNER_STOPPED"; at: number }
  | { type: "CLAIM_SUCCEEDED"; number: string; record: RecordInfo; href?: string; at: number }
  | { type: "CLAIM_FAILED"; reason: ClaimFailure; retryAfter: number | null; at: number }
  | { type: "LOOKUP_RESULT"; seq: number; result: LookupResult; at: number }
  | { type: "SEND_STAGE"; stage: SendStage }
  /**
   * The check made right before sending did not find the recipient the person confirmed.
   * Nothing was sent. `result` is what the check found.
   */
  | { type: "RECIPIENT_LOST"; result: LookupResult; at: number }
  | { type: "SEND_SUCCEEDED"; hash: string; href: string; at: number }
  | {
      type: "SEND_FAILED";
      code: string;
      unknown: boolean;
      at: number;
      href?: string;
      reason?: SendFailure;
    }
  | { type: "WALLET_SEARCH_STARTED" }
  | { type: "WALLET_SEARCH_DONE"; wallets: WalletOption[] }
  | { type: "WALLET_SEARCH_FAILED" }
  | { type: "WALLET_ASK_STARTED"; wallet: WalletOption }
  | { type: "WALLET_CONNECTED"; wallet: WalletOption; address: string; purpose: WalletPurpose }
  | { type: "WALLET_ASK_FAILED"; wallet: WalletOption; reason: WalletFailure }
  | { type: "WATCHER_STATUS"; status: WatcherStatus }
  | {
      type: "PAYMENT_ARRIVED";
      payment: IncomingPaymentEvent;
      via: "stream" | "poll";
      href: string;
      at: number;
    }
  | { type: "REVOKE_SUCCEEDED"; revokedAt: string; href?: string; at: number }
  | { type: "REVOKE_FAILED"; reason: RevokeFailure; at: number }
  | { type: "READER_STARTED"; id: ReaderId }
  | { type: "READER_RESULT"; id: ReaderId; status: Exclude<ReaderStatus, "checking">; at: number };

/* ---------------------------------------------------------------- initial */

/** The Pay side starts on the fictional sample payee, +44 7700 900 100. */
export const SAMPLE_E164 = "+447700900100";
export const DEFAULT_AMOUNT = 1;
export const MIN_AMOUNT = 1;
export const MAX_AMOUNT = 100;
const ACTIVITY_LIMIT = 50;
const INCOMING_LIMIT = 50;

function freshPay(e164: string, prefill: Prefill, seq: number, currency: Currency): Pay {
  const { country, national } = splitE164(e164, DEFAULT_COUNTRY);
  return withEntry(
    {
      country,
      national,
      prefill,
      amount: DEFAULT_AMOUNT,
      currency,
      note: "",
      lookup: { status: "incomplete" },
      tray: { kind: "closed" },
      seq,
    },
    country,
    national,
    prefill,
  );
}

/** Paying starts from our test wallet, with no wallet of the person's connected. */
function noWallet(): Wallets {
  return { source: "test", connected: null, search: { status: "idle" }, ask: { status: "idle" } };
}

function nothingReceived(): Incoming {
  return { items: [], totals: { USDC: 0, XLM: 0 }, watcher: "idle", lastArrivedId: null };
}

/** The currency a new payment starts in. */
function usualCurrency(terms: PayTerms): Currency {
  return terms.currencies[0] ?? "XLM";
}

export function createInitialState(terms: PayTerms = PLAIN_TERMS): State {
  return {
    terms,
    tab: "mine",
    guest: {
      phase: "idle",
      keysMade: false,
      owner: null,
      payer: null,
      fundingHash: null,
      fundingHref: null,
      dollars: null,
    },
    mine: { kind: "take" },
    pay: freshPay(SAMPLE_E164, "sample", 0, usualCurrency(terms)),
    wallets: noWallet(),
    trail: { done: [false, false, false, false], view: "collapsed" },
    incoming: nothingReceived(),
    activity: [],
    nextId: 1,
  };
}

/* ---------------------------------------------------------------- helpers */

/** Sets the entry and starts a new lookup when the number is complete. */
function withEntry(pay: Pay, country: CountryCode, national: string, prefill: Prefill): Pay {
  const e164 = entryToE164(country, national);
  const seq = pay.seq + 1;
  return {
    ...pay,
    country,
    national,
    prefill,
    seq,
    lookup: e164 ? { status: "looking", e164, seq } : { status: "incomplete" },
  };
}

/** Puts one item at the top of the Activity list. */
function record(state: State, at: number, item: NewActivity): State {
  const entry = { ...item, id: state.nextId, at } as ActivityItem;
  return {
    ...state,
    nextId: state.nextId + 1,
    activity: [entry, ...state.activity].slice(0, ACTIVITY_LIMIT),
  };
}

function markTrail(state: State, index: 0 | 1 | 2 | 3): State {
  if (state.trail.done[index]) return state;
  const done = [...state.trail.done] as Trail["done"];
  done[index] = true;
  return { ...state, trail: { ...state.trail, done } };
}

function setTray(state: State, tray: Tray): State {
  return { ...state, pay: { ...state.pay, tray } };
}

/** The tray that says why nothing was sent. */
function outcomeTray(
  outcome: OutcomeKind,
  e164: string,
  over: Partial<Extract<Tray, { kind: "outcome" }>> = {},
): Tray {
  return {
    kind: "outcome",
    outcome,
    e164,
    expiredAt: null,
    retryUntil: null,
    afterRevoke: false,
    nothingSent: true,
    ...over,
  };
}

/** Shows that a number cannot be paid, in the words of what the look-up found. */
function missed(state: State, e164: string, result: Miss, retryUntil: number | null): State {
  if (result.status === "none" || result.status === "invalid") {
    const afterRevoke = state.mine.kind === "revoked" && claimOf(state.mine)?.number === e164;
    const next = setTray(state, outcomeTray("none", e164, { afterRevoke }));
    return afterRevoke ? markTrail(next, 3) : next;
  }
  const expiredAt = result.status === "expired" ? result.expiredAt : null;
  return setTray(state, outcomeTray(result.status, e164, { expiredAt, retryUntil }));
}

function startClaim(wallet: ConnectedWallet | null): Mine {
  return { kind: "claiming", wallet, stage: "writing", writing: "pending", error: null };
}

/** What one payment keeps from tray to tray. */
function paymentOf(tray: Payment): Payment {
  const { recipient, amount, currency, note, isNew, wallet } = tray;
  return { recipient, amount, currency, note, isNew, wallet };
}

/** Back to the confirm step with something changed, so nothing is sent without a new hold. */
function confirmAgain(payment: Payment, change: Partial<Payment>): Tray {
  return { kind: "confirm", ...paymentOf(payment), ...change };
}

/** A payment that did not go out, and why. */
function notSent(payment: Payment, reason: SendFailure, code: string = reason): Tray {
  return { kind: "failed", ...paymentOf(payment), code, reason, unknown: false, href: null };
}

/** What the next payment can be in: our test wallet may have no dollars to send. */
export function currenciesNow(state: State): readonly Currency[] {
  const { currencies } = state.terms;
  return state.wallets.source === "test" && state.guest.dollars === false
    ? currencies.filter((currency) => currency !== "USDC")
    : currencies;
}

/** A payment from the person's wallet waits for that wallet; ours may still be being made. */
function firstStage(state: State, payment: Payment): SendStage {
  if (payment.wallet) return "approve";
  return state.guest.phase === "ready" ? "signing" : "wallet";
}

export function claimOf(mine: Mine): Claim | null {
  return mine.kind === "claimed" || mine.kind === "revoking" || mine.kind === "revoked"
    ? mine.claim
    : null;
}

function clampAmount(amount: number): number {
  if (!Number.isFinite(amount)) return DEFAULT_AMOUNT;
  return Math.min(MAX_AMOUNT, Math.max(MIN_AMOUNT, Math.round(amount)));
}

const TRAY_LOCKED: ReadonlySet<Tray["kind"]> = new Set(["sending"]);

/* ---------------------------------------------------------------- reducer */

/** One event, then the rules that hold whichever case handled it. */
export function reducer(state: State, event: Event): State {
  const next = step(state, event);
  if (next === state) return state;
  // A note belongs to the payment being written: clearing the number clears it too.
  if ((event.type === "KEYPAD_CLEAR" || event.type === "DIFFERENT_NUMBER") && next.pay.note !== "")
    return { ...next, pay: { ...next.pay, note: "" } };
  return next;
}

function step(state: State, event: Event): State {
  switch (event.type) {
    /* ----- navigation */
    case "TAB_CHANGED": {
      if (state.tab === event.tab || TRAY_LOCKED.has(state.pay.tray.kind)) return state;
      const next = { ...state, tab: event.tab };
      // The answer from an earlier visit to Pay may be out of date: the owner may have unlinked
      // the number since, in this very tab even. "Too many tries" keeps its waiting time.
      const { lookup } = state.pay;
      if (event.tab !== "pay" || lookup.status !== "done") return next;
      if (lookup.result.status === "rate_limited") return next;
      const { country, national, prefill } = state.pay;
      return { ...next, pay: withEntry(state.pay, country, national, prefill) };
    }

    /* ----- My number: claim */
    case "TAKE_NUMBER": {
      if (state.mine.kind !== "take") return state;
      return {
        ...state,
        tab: "mine",
        guest:
          state.guest.phase === "failed"
            ? { ...state.guest, phase: "idle", keysMade: false }
            : state.guest,
        mine: startClaim(event.wallet ?? null),
      };
    }
    case "CLAIM_RETRY": {
      if (state.mine.kind !== "claiming" || !state.mine.error) return state;
      return {
        ...state,
        guest:
          state.mine.error.step === "funding"
            ? { ...state.guest, phase: "idle", keysMade: false }
            : state.guest,
        mine: startClaim(state.mine.wallet),
      };
    }
    case "CLAIM_LEFT":
      if (state.mine.kind !== "claiming" || !state.mine.error) return state;
      return { ...state, mine: { kind: "take" } };
    case "OWNER_STAGE": {
      const { mine } = state;
      if (mine.kind !== "claiming" && mine.kind !== "revoking") return state;
      return mine.stage === event.stage
        ? state
        : { ...state, mine: { ...mine, stage: event.stage } };
    }
    case "OWNER_STOPPED": {
      const { mine } = state;
      if (mine.kind === "revoking")
        return { ...state, mine: { kind: "claimed", claim: mine.claim, revokeError: "stopped" } };
      if (mine.kind !== "claiming") return state;
      const error: ClaimError = { step: "writing", reason: "stopped", retryUntil: null };
      return { ...state, mine: { ...mine, stage: "writing", writing: "error", error } };
    }
    case "GUEST_STEP": {
      const guest: Guest =
        event.step === "keys"
          ? { ...state.guest, phase: "keys" }
          : { ...state.guest, phase: "funding", keysMade: true };
      return { ...state, guest };
    }
    case "GUEST_READY": {
      let next: State = {
        ...state,
        guest: {
          phase: "ready",
          keysMade: true,
          owner: event.owner,
          payer: event.payer,
          fundingHash: event.fundingHash,
          fundingHref: event.fundingHref,
          dollars: event.dollars,
        },
      };
      const { tray } = next.pay;
      if (tray.kind === "sending" && tray.stage === "wallet") {
        // A wallet with no dollars cannot send any: nothing was built yet.
        const broke = tray.currency === "USDC" && !event.dollars;
        next = setTray(next, broke ? notSent(tray, "no_dollars") : { ...tray, stage: "signing" });
      }
      // What was chosen and cannot be paid any more falls back to the usual one.
      if (!currenciesNow(next).includes(next.pay.currency)) {
        const currency = currenciesNow(next)[0] ?? "XLM";
        next = { ...next, pay: { ...next.pay, currency } };
      }
      return next;
    }
    case "GUEST_FAILED": {
      let next: State = { ...state, guest: { ...state.guest, phase: "failed" } };
      // Linking the person's own wallet does not need our demo wallets: it goes on.
      if (next.mine.kind === "claiming" && next.mine.wallet === null) {
        next = { ...next, mine: { ...next.mine, writing: "pending", error: { step: "funding" } } };
      }
      const tray = next.pay.tray;
      // A payment from the person's own wallet does not need our test wallet: it goes on.
      if (tray.kind === "sending" && tray.wallet === null) {
        // Funding failed before any payment was built: nothing was sent.
        next = setTray(next, notSent(tray, "refused", "funding"));
      }
      return next;
    }
    case "CLAIM_WRITING":
      if (state.mine.kind !== "claiming") return state;
      return { ...state, mine: { ...state.mine, writing: "active", error: null } };
    case "CLAIM_SUCCEEDED": {
      if (state.mine.kind !== "claiming") return state;
      const { wallet } = state.mine;
      const claim: Claim = { number: event.number, record: event.record, wallet };
      let next: State = {
        ...state,
        mine: { kind: "claimed", claim, revokeError: null },
        incoming: nothingReceived(),
      };
      next = markTrail(next, 0);
      return record(next, event.at, {
        kind: "linked",
        number: event.number,
        href: event.href ?? null,
      });
    }
    case "CLAIM_FAILED": {
      if (state.mine.kind !== "claiming") return state;
      return {
        ...state,
        mine: {
          ...state.mine,
          stage: "writing",
          writing: "error",
          error: {
            step: "writing",
            reason: event.reason,
            retryUntil: event.retryAfter != null ? event.at + event.retryAfter * 1000 : null,
          },
        },
      };
    }

    /* ----- Pay: entry */
    case "PAY_OWN": {
      const claim = claimOf(state.mine);
      if (!claim || TRAY_LOCKED.has(state.pay.tray.kind)) return state;
      // The button says "from our test wallet", so that is what Pay sends from.
      return {
        ...state,
        tab: "pay",
        pay: freshPay(claim.number, "own", state.pay.seq, state.pay.currency),
        wallets: { ...state.wallets, source: "test" },
      };
    }
    case "PAY_SAMPLE":
      if (TRAY_LOCKED.has(state.pay.tray.kind)) return state;
      return {
        ...state,
        tab: "pay",
        pay: freshPay(SAMPLE_E164, "sample", state.pay.seq, state.pay.currency),
      };
    case "KEYPAD_DIGIT": {
      if (state.pay.tray.kind !== "closed") return state;
      // The first key typed over a prefilled number (the sample, the person's own) replaces it.
      const typed = state.pay.prefill === null ? state.pay.national : "";
      // A digit, or "+" at the start. "+90…" and "0090…" also choose the country.
      const entry = typeKey({ country: state.pay.country, national: typed }, event.digit);
      if (!entry) return state;
      return { ...state, pay: withEntry(state.pay, entry.country, entry.national, null) };
    }
    case "KEYPAD_BACKSPACE": {
      if (state.pay.national.length === 0 || state.pay.tray.kind !== "closed") return state;
      const national = state.pay.national.slice(0, -1);
      return { ...state, pay: withEntry(state.pay, state.pay.country, national, null) };
    }
    case "KEYPAD_CLEAR":
    case "DIFFERENT_NUMBER": {
      if (TRAY_LOCKED.has(state.pay.tray.kind)) return state;
      if (event.type === "KEYPAD_CLEAR" && state.pay.tray.kind !== "closed") return state;
      const pay = withEntry(
        { ...state.pay, tray: { kind: "closed" } },
        state.pay.country,
        "",
        null,
      );
      return { ...state, pay };
    }
    case "ENTRY_PASTED": {
      if (state.pay.tray.kind !== "closed") return state;
      // Digits only; a leading "+" stays while it does not name a country yet.
      const national = capDigits(cleanEntry(event.national));
      return { ...state, pay: withEntry(state.pay, event.country, national, null) };
    }
    case "COUNTRY_CHANGED": {
      if (state.pay.tray.kind !== "closed" || event.country === state.pay.country) return state;
      // Digits the person typed move to the new country. A prefilled number belongs
      // to its own country and an unfinished "+…" was naming another one: both go.
      const typed = state.pay.prefill === null && !state.pay.national.startsWith("+");
      const national = typed ? state.pay.national : "";
      return { ...state, pay: withEntry(state.pay, event.country, national, null) };
    }
    case "AMOUNT_CHANGED":
      if (state.pay.tray.kind !== "closed") return state;
      return { ...state, pay: { ...state.pay, amount: clampAmount(event.amount) } };
    case "NOTE_CHANGED": {
      // The note can change only while nothing is being reviewed or sent.
      if (state.pay.tray.kind !== "closed") return state;
      const note = clampNote(event.note, state.terms.noteBytes);
      return note === state.pay.note ? state : { ...state, pay: { ...state.pay, note } };
    }
    case "CURRENCY_CHOSEN": {
      const { currency } = event;
      if (state.pay.tray.kind !== "closed" || state.pay.currency === currency) return state;
      if (!currenciesNow(state).includes(currency)) return state;
      return { ...state, pay: { ...state.pay, currency } };
    }
    case "LOOKUP_RESULT": {
      const lookup = state.pay.lookup;
      if (lookup.status !== "looking" || lookup.seq !== event.seq) return state; // stale
      const retryUntil =
        event.result.status === "rate_limited" ? event.at + event.result.retryAfter * 1000 : null;
      return {
        ...state,
        pay: {
          ...state.pay,
          lookup: {
            status: "done",
            e164: lookup.e164,
            seq: lookup.seq,
            result: event.result,
            retryUntil,
          },
        },
      };
    }
    case "LOOKUP_RETRY": {
      if (TRAY_LOCKED.has(state.pay.tray.kind)) return state;
      const pay = withEntry(
        { ...state.pay, tray: { kind: "closed" } },
        state.pay.country,
        state.pay.national,
        state.pay.prefill,
      );
      return { ...state, pay };
    }

    /* ----- Pay: trays */
    case "REVIEW": {
      const lookup = state.pay.lookup;
      if (lookup.status !== "done" || state.pay.tray.kind !== "closed") return state;
      const result = lookup.result;
      const { amount, currency } = state.pay;
      switch (result.status) {
        case "found": {
          const recipient: Recipient = {
            e164: result.e164,
            record: result.record,
            destination: result.destination,
            path: result.path,
          };
          return setTray(state, {
            kind: "confirm",
            recipient,
            amount,
            currency,
            note: noteToSend(state.pay.note, state.terms.noteBytes),
            wallet: state.wallets.source === "own" ? state.wallets.connected : null,
            isNew: isNewNumber(result.record.ownerSince, event.now),
          });
        }
        case "invalid":
          return state;
        default:
          // No transaction is built for a number that cannot be paid.
          return missed(state, lookup.e164, result, lookup.retryUntil);
      }
    }
    case "SEND_CONFIRMED": {
      const tray = state.pay.tray;
      if (tray.kind !== "confirm") return state;
      const payment = paymentOf(tray);
      return setTray(state, { kind: "sending", ...payment, stage: firstStage(state, payment) });
    }
    case "SEND_RETRY": {
      // Only ever on an explicit user tap: a failed payment is never resent automatically.
      const tray = state.pay.tray;
      if (tray.kind !== "failed") return state;
      const payment = paymentOf(tray);
      return setTray(state, { kind: "sending", ...payment, stage: firstStage(state, payment) });
    }
    case "RECIPIENT_LOST": {
      const tray = state.pay.tray;
      if (tray.kind !== "sending") return state;
      const { result } = event;
      const { e164 } = tray.recipient;
      const retryUntil =
        result.status === "rate_limited" ? event.at + result.retryAfter * 1000 : null;
      // The line under the number says what the check found, not what it said before.
      const checked: State = {
        ...state,
        pay: {
          ...state.pay,
          lookup: { status: "done", e164, seq: state.pay.seq, result, retryUntil },
        },
      };
      if (result.status === "found") return setTray(checked, outcomeTray("moved", e164));
      return missed(checked, e164, result, retryUntil);
    }
    case "SEND_STAGE": {
      const tray = state.pay.tray;
      if (tray.kind !== "sending" || tray.stage === event.stage) return state;
      return setTray(state, { ...tray, stage: event.stage });
    }
    case "SEND_STOPPED": {
      // The person stopped waiting for their wallet. Nothing was submitted, and the
      // effect drops the wallet's answer if it still comes (see effects.ts).
      const tray = state.pay.tray;
      if (tray.kind !== "sending" || tray.stage !== "approve") return state;
      return setTray(state, {
        kind: "failed",
        ...paymentOf(tray),
        code: "stopped",
        reason: "stopped",
        unknown: false,
        href: null,
      });
    }
    case "SEND_FROM_TEST": {
      // After the person's wallet could not pay: the same payment from our test wallet.
      // It goes back to the confirm step, so nothing is sent without a new hold.
      const tray = state.pay.tray;
      if (tray.kind !== "failed" || tray.wallet === null || tray.unknown) return state;
      const isNew = isNewNumber(tray.recipient.record.ownerSince, event.now);
      const next: State = { ...state, wallets: { ...state.wallets, source: "test" } };
      const currency = currenciesNow(next).includes(tray.currency) ? tray.currency : "XLM";
      return setTray(next, confirmAgain(tray, { wallet: null, isNew, currency }));
    }
    case "SEND_IN_XLM": {
      const tray = state.pay.tray;
      if (tray.kind !== "failed" || tray.unknown || tray.currency === "XLM") return state;
      const next: State = { ...state, pay: { ...state.pay, currency: "XLM" } };
      return setTray(next, confirmAgain(tray, { currency: "XLM" }));
    }
    case "SEND_SUCCEEDED": {
      const tray = state.pay.tray;
      if (tray.kind !== "sending") return state;
      // The payment is done: the receipt keeps its note and the field is empty for the next one.
      const next: State = {
        ...state,
        pay: {
          ...state.pay,
          note: "",
          tray: {
            kind: "receipt",
            ...paymentOf(tray),
            hash: event.hash,
            href: event.href,
          },
        },
      };
      return record(next, event.at, {
        kind: "sent",
        amount: tray.amount,
        currency: tray.currency,
        number: tray.recipient.e164,
        note: tray.note,
        href: event.href,
      });
    }
    case "SEND_FAILED": {
      const tray = state.pay.tray;
      if (tray.kind !== "sending") return state;
      const next = setTray(state, {
        kind: "failed",
        ...paymentOf(tray),
        code: event.code,
        reason: event.reason ?? "refused",
        unknown: event.unknown,
        href: event.href ?? null,
      });
      // A refused payment sent nothing, so it leaves no row. One with no answer might
      // have gone through: it is listed, with the link that shows what happened.
      if (!event.unknown) return next;
      return record(next, event.at, {
        kind: "unconfirmed",
        amount: tray.amount,
        currency: tray.currency,
        number: tray.recipient.e164,
        note: tray.note,
        href: event.href ?? null,
      });
    }
    case "TRAY_CLOSED":
      if (state.pay.tray.kind === "closed" || TRAY_LOCKED.has(state.pay.tray.kind)) return state;
      return setTray(state, { kind: "closed" });

    /* ----- Pay: which wallet the money comes from */
    case "SOURCE_CHOSEN": {
      // It can change only while nothing is being reviewed or sent.
      if (state.pay.tray.kind !== "closed" || state.wallets.source === event.source) return state;
      // The person's own wallet can be chosen only once it has given access.
      if (event.source === "own" && state.wallets.connected === null) return state;
      return { ...state, wallets: { ...state.wallets, source: event.source } };
    }
    case "WALLET_SEARCH_STARTED":
      return {
        ...state,
        wallets: { ...state.wallets, search: { status: "looking" }, ask: { status: "idle" } },
      };
    case "WALLET_SEARCH_DONE":
      if (state.wallets.search.status !== "looking") return state;
      return {
        ...state,
        wallets: { ...state.wallets, search: { status: "done", wallets: event.wallets } },
      };
    case "WALLET_SEARCH_FAILED":
      if (state.wallets.search.status !== "looking") return state;
      return { ...state, wallets: { ...state.wallets, search: { status: "failed" } } };
    case "WALLET_ASK_STARTED":
      return {
        ...state,
        wallets: { ...state.wallets, ask: { status: "asking", wallet: event.wallet } },
      };
    case "WALLET_CONNECTED": {
      // The person may have left while the wallet was deciding: then nothing changes.
      const ask = state.wallets.ask;
      if (ask.status !== "asking" || ask.wallet.id !== event.wallet.id) return state;
      return {
        ...state,
        wallets: {
          ...state.wallets,
          // A wallet connected to link a number to does not become the one that pays.
          source: event.purpose === "pay" ? "own" : state.wallets.source,
          connected: { id: event.wallet.id, name: event.wallet.name, address: event.address },
          ask: { status: "idle" },
        },
      };
    }
    case "WALLET_ASK_FAILED": {
      const ask = state.wallets.ask;
      if (ask.status !== "asking" || ask.wallet.id !== event.wallet.id) return state;
      return {
        ...state,
        wallets: {
          ...state.wallets,
          ask: { status: "failed", wallet: event.wallet, reason: event.reason },
        },
      };
    }
    case "WALLET_ASK_LEFT":
      if (state.wallets.ask.status === "idle") return state;
      return { ...state, wallets: { ...state.wallets, ask: { status: "idle" } } };

    /* ----- incoming payments */
    case "WATCHER_STATUS":
      if (state.incoming.watcher === event.status) return state;
      return { ...state, incoming: { ...state.incoming, watcher: event.status } };
    case "PAYMENT_ARRIVED": {
      const claim = claimOf(state.mine);
      if (!claim) return state;
      if (state.incoming.items.some((p) => p.id === event.payment.id)) return state;
      const { memo, ...payment } = event.payment;
      const item: IncomingItem = {
        ...payment,
        href: event.href,
        fromTestWallet: payment.from === state.guest.payer,
        note: receivedNote(memo),
      };
      let next: State = {
        ...state,
        incoming: {
          items: [item, ...state.incoming.items].slice(0, INCOMING_LIMIT),
          totals: {
            ...state.incoming.totals,
            [item.currency]: state.incoming.totals[item.currency] + toUnits(item.amount),
          },
          watcher:
            event.via === "stream"
              ? "live"
              : state.incoming.watcher === "offline"
                ? "polling"
                : state.incoming.watcher,
          lastArrivedId: item.id,
        },
      };
      next = markTrail(next, 1);
      return record(next, event.at, {
        kind: "received",
        amount: item.amount,
        currency: item.currency,
        note: item.note,
        href: item.href,
      });
    }

    /* ----- My number: revoke */
    case "REVOKE_REQUESTED":
    case "REVOKE_RETRY":
      if (state.mine.kind !== "claimed") return state;
      return { ...state, mine: { kind: "revoking", claim: state.mine.claim, stage: "writing" } };
    case "REVOKE_SUCCEEDED": {
      if (state.mine.kind !== "revoking") return state;
      const claim = state.mine.claim;
      let next: State = {
        ...state,
        mine: { kind: "revoked", claim, revokedAt: event.revokedAt, readers: [] },
      };
      next = markTrail(next, 2);
      return record(next, event.at, {
        kind: "unlinked",
        number: claim.number,
        href: event.href ?? null,
      });
    }
    case "REVOKE_FAILED": {
      if (state.mine.kind !== "revoking") return state;
      return {
        ...state,
        mine: { kind: "claimed", claim: state.mine.claim, revokeError: event.reason },
      };
    }
    case "READER_STARTED": {
      if (state.mine.kind !== "revoked") return state;
      const readers = state.mine.readers.filter((r) => r.id !== event.id);
      return {
        ...state,
        mine: { ...state.mine, readers: [...readers, { id: event.id, status: "checking" }] },
      };
    }
    case "READER_RESULT": {
      if (state.mine.kind !== "revoked" || !state.mine.readers.some((r) => r.id === event.id))
        return state;
      const readers = state.mine.readers.map((r) =>
        r.id === event.id ? { ...r, status: event.status } : r,
      );
      return { ...state, mine: { ...state.mine, readers } };
    }
    case "PAY_AGAIN": {
      if (state.mine.kind !== "revoked" || TRAY_LOCKED.has(state.pay.tray.kind)) return state;
      return {
        ...state,
        tab: "pay",
        pay: freshPay(state.mine.claim.number, "own", state.pay.seq, state.pay.currency),
      };
    }

    /*
     * ----- start over: back to the first screen. The keys already made stay in memory,
     * and so does the Activity list: what happened in this visit still happened.
     * A connected wallet is forgotten: paying starts from our test wallet again.
     */
    case "START_OVER": {
      if (
        TRAY_LOCKED.has(state.pay.tray.kind) ||
        state.mine.kind === "claiming" ||
        state.mine.kind === "revoking"
      ) {
        return state;
      }
      return {
        ...createInitialState(state.terms),
        guest: state.guest,
        activity: state.activity,
        nextId: state.nextId,
      };
    }

    /* ----- the trail */
    case "TRAIL_EXPANDED":
      return { ...state, trail: { ...state.trail, view: "expanded" } };
    case "TRAIL_COLLAPSED":
      return { ...state, trail: { ...state.trail, view: "collapsed" } };
    case "TRAIL_HIDDEN":
      return { ...state, trail: { ...state.trail, view: "hidden" } };
    case "TRAIL_SHOWN":
      return state.trail.view === "hidden"
        ? { ...state, trail: { ...state.trail, view: "collapsed" } }
        : state;
    case "TRAIL_RESTARTED": {
      if (
        TRAY_LOCKED.has(state.pay.tray.kind) ||
        state.mine.kind === "claiming" ||
        state.mine.kind === "revoking"
      ) {
        return { ...state, trail: { ...state.trail, view: "expanded" } };
      }
      if (state.mine.kind === "revoked") {
        // The loop is finished: start over with a fresh number. Keys stay in memory.
        return {
          ...state,
          tab: "mine",
          mine: { kind: "take" },
          pay: freshPay(SAMPLE_E164, "sample", state.pay.seq, state.pay.currency),
          incoming: nothingReceived(),
          trail: { done: [false, false, false, false], view: "expanded" },
        };
      }
      return {
        ...state,
        trail: { done: [state.mine.kind === "claimed", false, false, false], view: "expanded" },
      };
    }
  }
  return state;
}

/* -------------------------------------------------------------- selectors */

export interface StepView {
  id: "keys" | "funding" | "writing";
  state: StepState;
}

/** The three claim steps, derived from the guest keys and the record write. */
export function claimSteps(state: State): StepView[] {
  const g = state.guest;
  const keys: StepState =
    g.phase === "keys"
      ? "active"
      : g.keysMade || g.phase === "funding" || g.phase === "ready"
        ? "done"
        : g.phase === "failed"
          ? "error"
          : "pending";
  const funding: StepState =
    g.phase === "funding"
      ? "active"
      : g.phase === "ready"
        ? "done"
        : g.phase === "failed" && g.keysMade
          ? "error"
          : "pending";
  const writing: StepState =
    state.mine.kind === "claiming" ? state.mine.writing : claimOf(state.mine) ? "done" : "pending";
  return [
    { id: "keys", state: keys },
    { id: "funding", state: funding },
    { id: "writing", state: writing },
  ];
}

/** The one line that says what is being done while a number is linked. */
export function claimLine(state: State): "wallet" | "money" | "approve" | "linking" {
  const { mine } = state;
  if (mine.kind === "claiming" && mine.wallet !== null)
    return mine.stage === "writing" ? "linking" : mine.stage;
  const [keys, funding] = claimSteps(state);
  if (keys?.state === "active" || keys?.state === "pending") return "wallet";
  if (funding?.state === "active" || funding?.state === "pending") return "money";
  return "linking";
}

/** Index of the current trail step (0 to 3), or "done" when all four are done. */
export function trailCurrent(trail: Trail): number | "done" {
  const i = trail.done.findIndex((d) => !d);
  return i === -1 ? "done" : i;
}

/** The E.164 number for the current entry, or null while incomplete. */
export function entryE164(pay: Pay): string | null {
  return entryToE164(pay.country, pay.national);
}

/** Review is enabled only once a lookup has finished with a reviewable result. */
export function canReview(state: State): boolean {
  const l = state.pay.lookup;
  return state.pay.tray.kind === "closed" && l.status === "done" && l.result.status !== "invalid";
}

/** What arrived, for the currencies that did: the usual one first. Never empty. */
export function incomingTotals(state: State): Array<{ currency: Currency; amount: number }> {
  const all = state.terms.currencies.map((currency) => ({
    currency,
    amount: fromUnits(state.incoming.totals[currency]),
  }));
  const arrived = all.filter((total) => total.amount > 0);
  return arrived.length > 0 ? arrived : all.slice(0, 1);
}
