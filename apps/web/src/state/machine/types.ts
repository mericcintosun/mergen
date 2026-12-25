/**
 * Everything the app knows, as types. The state lives in memory: the phone number is never put
 * in the URL, the page title, a cookie or a log, and the only copy that outlives the tab is
 * sealed with the person's passkey (state/device.ts). Secret keys are never in here.
 */
import type { CountryCode } from "../phone";
import type { Currency } from "../money";
import type {
  ConnectedWallet,
  Wallet,
  WalletFailure,
  WalletKind,
  WalletOption,
} from "../wallets/types";

export type Tab = "mine" | "pay" | "activity";
export type LookupPath = "blind" | "server";

/** The fields of a number's record that the app reads (a subset of RecordView in @mergenpay/core). */
export interface RecordInfo {
  identifier: string;
  /**
   * Who vouched for the number: our number service, for a real one the contract that checks
   * what Telegram has signed, or for a practice number the contract of the practice login.
   * Everything that is done with the record later has to name it.
   */
  attester?: string;
  /** The wallet the number leads to. */
  owner: string;
  source: string;
  claimedAt: string;
  /** Since when it leads to this wallet. */
  ownerSince: string;
  expiresAt: string;
  /** What Stellar drew for the person who has the number. Shown as three pictures. */
  mark: number;
  /** Since when that person has it, whatever wallet was behind it. */
  markSince: string;
}

/* ------------------------------------------------------------ the test wallets */

/** The public side of the two wallets made in this tab. Their secrets stay in key-vault.ts. */
export interface Guest {
  phase: "idle" | "keys" | "funding" | "ready" | "failed";
  owner: string | null;
  payer: string | null;
  /** Whether our test wallet got test dollars. Null while it is not known. */
  dollars: boolean | null;
}

/* ------------------------------------------------------------ my number */

/** Why a wallet did not approve something. */
export type WalletRefusal =
  /** The person said no. */
  | "cancelled"
  | "no_answer"
  | "wrong_network"
  /** The wallet approved with another account than the one it gave access to. */
  | "other_account"
  /** The wallet sent back something else than what it was asked to approve. */
  | "changed"
  | "wallet_failed";

/** Why a wallet could not be made or opened with a passkey. */
export type PasskeyFailure =
  | "cancelled"
  /** This browser, or the place it keeps passkeys in, cannot hold a wallet. */
  | "unsupported"
  /** The passkey is not on this device any more. */
  | "not_found"
  | "failed";

/** Why a number that the person typed was not taken as theirs. */
export type RecallFailure =
  /** It leads to another wallet, or to none. */
  | "elsewhere"
  /** Stellar could not be asked. */
  | "failed";

/**
 * Where setting up is. The screen shows three steps: the wallet ("wallet", "money", "making"),
 * the number ("number", "proof") and the link ("confirm", "approve", "linking").
 */
export type SetupStage =
  | "wallet"
  | "money"
  /** A wallet that is a program on Stellar is being made there, and gets its test money. */
  | "making"
  | "number"
  /** Telegram has answered. This device checks the answer and makes the proof of it. */
  | "proof"
  /** All is ready, and the wallet can be asked only right after a press. */
  | "confirm"
  | "approve"
  | "linking";

/** Where the person can log in to say that a number is theirs. */
export type Login = "telegram" | "practice";

/** What a login needs to know to say so. */
export interface LoginQuestion {
  clientId: string;
  nonce: string;
}

/** The same for the practice login, with a number to start with once a free one is known. */
export interface PracticeQuestion extends LoginQuestion {
  number?: string;
}

/**
 * The questions the person can answer now: Telegram's, and the practice login's where there is
 * one. An answer fits only the question it was given to, so each login has its own. Both are
 * ready before the press, because a browser opens a window only inside one.
 */
export interface ProofRequest extends LoginQuestion {
  practice: PracticeQuestion | null;
}

export type SetupFailure =
  | "no_money"
  | "pool_exhausted"
  | "rate_limited"
  | "bad_signature"
  | "taken"
  | "not_proven"
  /** A number that Telegram has given out itself. It works there only, so nobody could pay it. */
  | "not_a_phone"
  /** This device could not make the proof. No service of ours can make it instead. */
  | "no_proof"
  /** What makes the proof did not reach this device: the connection dropped, or a file is gone. */
  | "no_prover"
  /** Telegram's answer has more letters than a proof can be made of. A very long name does that. */
  | "name_too_long"
  | "unavailable"
  /** The connection dropped after the link was sent: it may have worked. A retry checks first. */
  | "unconfirmed"
  | "low_funds"
  /** The person stopped waiting before their wallet answered. */
  | "stopped"
  | `passkey_${PasskeyFailure}`
  /** A passkey was made and its wallet is not there yet: one more try goes on with it. */
  | "passkey_unfinished"
  | WalletRefusal;

export interface SetupError {
  reason: SetupFailure;
  /** Set when there is a wait before the next try. */
  retryUntil: number | null;
}

/**
 * Where a number comes from:
 * - "demo": a made-up one that our number service gives out;
 * - "telegram": the person's own, shown by Telegram to be theirs;
 * - "practice": a made-up one from the practice login, which is linked the way a real one is.
 */
export type NumberSource = "demo" | Login;

/** A number that leads to one of the person's wallets. */
export interface Claim {
  number: string;
  source: NumberSource;
  record: RecordInfo;
  wallet: Wallet;
}

export type ChangeFailure =
  | "failed"
  /** It was sent and nobody could say how it ended. */
  | "unknown"
  | "no_money"
  | "low_funds"
  | "stopped"
  | WalletRefusal;

/** Why a link was not made to last longer. */
export type KeepFailure =
  | ChangeFailure
  /** Telegram named another number than the one that is linked. */
  | "other_number"
  | Extract<
      SetupFailure,
      "taken" | "not_proven" | "no_proof" | "no_prover" | "name_too_long" | "rate_limited"
    >;

export type ReaderId = "thisApp" | "walletLookup";
export type ReaderStatus = "checking" | "found" | "not-found" | "error";
export interface Reader {
  id: ReaderId;
  status: ReaderStatus;
}

export type Mine =
  /** lost: the number that this device had noted does not lead to the wallet here any more. */
  | { kind: "start"; lost?: boolean }
  /**
   * A wallet waits for its passkey. `known`: it was made on this device, so the app knows which
   * passkey that is. Otherwise the person picks it from the browser's own list.
   */
  | { kind: "locked"; known: boolean; opening: boolean; error: PasskeyFailure | null }
  /** The wallet is open, and nothing on this device says which number leads to it. */
  | { kind: "recall"; checking: boolean; error: RecallFailure | null }
  | {
      kind: "setup";
      how: WalletKind;
      source: NumberSource;
      /** Null until there is one. */
      wallet: Wallet | null;
      stage: SetupStage;
      /** Shown as soon as it is known, while Stellar is still linking it. */
      number: string | null;
      /** Set while the app waits for the person to log in and show which number is theirs. */
      proof: ProofRequest | null;
      /** Since when this device has been checking Telegram's answer. */
      checkingSince?: number;
      /** The tabs were there when it began, and stay (hasTabs in ./selectors.ts). */
      tabs?: boolean;
      error: SetupError | null;
    }
  /**
   * problem: why the last change did not work.
   * kept: the last change was that the link lasts longer, and it worked.
   */
  | {
      kind: "linked";
      claim: Claim;
      problem:
        | { what: "move" | "unlink"; reason: ChangeFailure }
        | { what: "keep"; reason: KeepFailure; retryUntil: number | null }
        | null;
      kept?: boolean;
    }
  /**
   * The number is being linked once more to the same wallet, so that the link lasts longer.
   * proof: set while Telegram is asked whether the number is still the person's.
   * checkingSince: since when this device has been checking its answer.
   */
  | {
      kind: "keeping";
      claim: Claim;
      stage: SetupStage;
      proof: ProofRequest | null;
      checkingSince?: number;
    }
  | { kind: "moving"; claim: Claim; to: Wallet | null; stage: SetupStage; asked: Wallet | null }
  | { kind: "unlinking"; claim: Claim; stage: "approve" | "linking" }
  | { kind: "unlinked"; claim: Claim; at: string; readers: Reader[] };

/* ------------------------------------------------------------ pay */

/** What a lookup returned, mirrored from ResolveResult in @mergenpay/sdk. */
export type LookupResult =
  | { status: "found"; path: LookupPath; e164: string; record: RecordInfo; destination: string }
  | { status: "none" | "conflict" | "invalid"; path: LookupPath }
  | { status: "expired"; path: LookupPath; expiredAt: string }
  | { status: "rate_limited"; retryAfter: number }
  | { status: "unavailable" };

/** A look-up whose answer is not "found": there is nobody to pay. */
export type Miss = Exclude<LookupResult, { status: "found" }>;

export type Lookup =
  | { status: "incomplete" }
  | { status: "looking"; e164: string; seq: number }
  | { status: "done"; e164: string; seq: number; result: LookupResult; retryUntil: number | null };

/**
 * What the payer can tell about who holds the number now, from the last time they paid it:
 * - "first": they never paid it from here;
 * - "same": the same person, in the same wallet;
 * - "moved": the same person, who moved the number to another wallet themselves;
 * - "someone-else": the number now belongs to somebody else.
 */
export type Familiar = "first" | "same" | "moved" | "someone-else";

/** Who held a number when it was paid from here. Kept by the number's identifier. */
export interface Known {
  mark: number;
  owner: string;
}

export interface Recipient {
  e164: string;
  record: RecordInfo;
  destination: string;
  path: LookupPath;
}

/** What is sent, worked out when the payment is reviewed. */
export interface Money {
  /** What the person typed, in dollars. */
  dollars: number;
  currency: Currency;
  /** What leaves the wallet, in `currency`, with up to 7 decimals. */
  amount: string;
}

/**
 * What every tray of one payment carries from confirm to receipt.
 * note: the trimmed note that travels with the payment, in public, or null.
 * isNew: the number was linked under 7 days ago, which the payment has to accept.
 */
export interface Payment {
  recipient: Recipient;
  money: Money;
  note: string | null;
  isNew: boolean;
  familiar: Familiar;
  from: Wallet;
}

/**
 * Where a payment being sent is:
 * - "wallet": our test wallet is still being made;
 * - "approve": the person's wallet has been asked and has not answered yet;
 * - "signing": the payment is signed and on its way to the network.
 */
export type SendStage = "wallet" | "approve" | "signing";

/**
 * Why a payment was not sent, where the app can tell. Each has its own sentence.
 * "refused" is every other definite failure.
 */
export type SendFailure =
  | "refused"
  | "stopped"
  /** The wallet has no account on the test network. */
  | "no_funds"
  | "not_enough"
  /** The person being paid cannot receive dollars yet. */
  | "no_line"
  /** Our test wallet got no test dollars: nobody was selling any. */
  | "no_dollars"
  /** The price of XLM moved while the payment was being approved. */
  | "rate_moved"
  | WalletRefusal;

export type OutcomeKind =
  | "none"
  | "expired"
  | "conflict"
  | "rate_limited"
  | "unavailable"
  /** The number leads to another wallet than the one the person confirmed. */
  | "moved";

/** Making a payment repeat, from its receipt. */
export type Repeat = "idle" | "asking" | "done" | "failed";

export type Tray =
  | { kind: "closed" }
  /** sure: the person said it is the right one, after the number had gone to somebody else. */
  | ({ kind: "confirm"; sure: boolean } & Payment)
  | ({ kind: "sending"; stage: SendStage } & Payment)
  /** order: what repeats this payment, as it was made. The list is read again meanwhile. */
  | ({
      kind: "receipt";
      hash: string;
      href: string;
      repeat: Repeat;
      order?: StandingOrder;
    } & Payment)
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
      afterUnlink: boolean;
    };

export type Prefill = "sample" | "own" | null;

export interface Pay {
  country: CountryCode;
  national: string;
  prefill: Prefill;
  /** In dollars, always. */
  amount: number;
  /** What it is paid in. */
  currency: Currency;
  /** The note as typed, never over the limit (see note.ts). It is public. */
  note: string;
  lookup: Lookup;
  tray: Tray;
  seq: number;
}

/* ------------------------------------------------------------ wallets */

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
  /** What Pay sends from. */
  source: WalletKind;
  /** The wallet made here with a passkey, once it has been opened. */
  passkey: { address: string } | null;
  /** The person's own wallet, once it has given access. */
  connected: ConnectedWallet | null;
  search: WalletSearch;
  ask: WalletAsk;
}

/** What is in the wallet the number leads to. */
export type Balance = Record<Currency, number>;

/** How many dollars one unit of each currency is worth, and when that was read. */
export interface Rates {
  at: string;
  dollarsPer: Readonly<Record<string, number>>;
}

/* ------------------------------------------------------------ what happened */

export interface IncomingItem {
  id: string;
  hash: string;
  from: string;
  amount: string;
  currency: Currency;
  at: string;
  href: string;
  /** The payer's public note, cleaned for display (see receivedNote), or null. */
  note: string | null;
}

export type WatcherStatus = "idle" | "live" | "polling" | "offline";

export interface Incoming {
  items: IncomingItem[];
  /** What arrived in each currency, in its smallest unit. */
  totals: Record<Currency, number>;
  watcher: WatcherStatus;
  lastArrivedId: string | null;
}

/**
 * One thing that happened in this visit, as the Activity tab lists it. Only a real
 * result makes an item. A payment of the person's own that was refused leaves none, because
 * nothing was sent. The one that Stellar stopped after a change of wallets does: it is in the
 * public record, and here is where to find it again.
 */
export type ActivityItem = { id: number; at: number } & (
  | {
      kind: "received";
      /** Of the payment itself, which can be read again after somebody has started over. */
      payment: string;
      amount: string;
      currency: Currency;
      note: string | null;
      href: string;
    }
  | { kind: "sent"; money: Money; number: string; note: string | null; href: string }
  /** Submitted, but the answer never came back: it may or may not have gone through. */
  | { kind: "unconfirmed"; money: Money; number: string; note: string | null; href: string | null }
  | { kind: "linked"; number: string; href: string | null }
  /** Linked once more to the same wallet, so that the link lasts longer. */
  | { kind: "kept"; number: string; href: string | null }
  | { kind: "moved"; number: string; href: string | null }
  /** Approved for the old wallet before the number moved, and stopped after it. */
  | { kind: "refused"; dollars: number; href: string | null }
  | { kind: "unlinked"; number: string; href: string | null }
  /** A payment that repeated, and does not any more. */
  | { kind: "stopped"; amount: string; currency: Currency; href: string | null }
);

export type NewActivity = ActivityItem extends infer Item
  ? Item extends unknown
    ? Omit<Item, "id" | "at">
    : never
  : never;

/**
 * How the number that a repeating payment goes to stands right now. Every payment reads the
 * number's record again, so this decides whether the next one can go out.
 */
export type OrderLink =
  /** Linked by the person that is meant, until then. */
  | { state: "linked"; until: string }
  /** The link has ended. It goes on once they link the number again, with the same wallet. */
  | { state: "ended" }
  /** The number leads to nobody. Its owner turned it off. */
  | { state: "off" }
  /** Linked by somebody else, or by the same person as if they were new. */
  | { state: "someone-else" };

/** A payment that repeats until the person stops it. */
export interface StandingOrder {
  id: string;
  identifier: string;
  /** Known only for orders made in this visit: the ledger has no phone numbers. */
  number: string | null;
  mark: number;
  /** What every payment is: an amount of one currency, the same each time. */
  amount: string;
  currency: Currency;
  everySeconds: number;
  left: number;
  nextAt: string;
  /** Null while nobody could tell. */
  link: OrderLink | null;
  stopping: boolean;
  /** The last try to stop it did not work, so it goes on. */
  notStopped: boolean;
}

/* ------------------------------------------------------------ the guide */

/** The things worth trying once, in order. Each is ticked by a real result. */
export const GUIDE_STEPS = ["link", "receive", "move", "again", "unlink", "blocked"] as const;
export type GuideStep = (typeof GUIDE_STEPS)[number];

/** How one of the two payments after a change of wallets is doing. */
export interface Trial {
  /** "stopped" is Stellar's refusal, in a ledger. "failed" is anything that says nothing. */
  status: "waiting" | "sending" | "stopped" | "arrived" | "failed";
  /** Where anybody can look at it. */
  href: string | null;
}

/**
 * The step "again": two payments from our test wallet to the same number. It approved the first
 * one for the old wallet before the change, and the second one is for the number as it is now.
 * Stellar has to stop the first and let the second through.
 */
export interface AfterMove {
  /** Null when our test wallet could not approve one in time: then there is only the new one. */
  old: Trial | null;
  fresh: Trial;
}

export interface Guide {
  done: Readonly<Record<GuideStep, boolean>>;
  hidden: boolean;
  /** The step that the person's own screen has shown, so that it comes into view by itself once. */
  seen: GuideStep | null;
  /** From a change of wallets on. Null before it, and once it was seen and the number moved again. */
  afterMove: AfterMove | null;
}

/* ------------------------------------------------------------ all of it */

export interface State {
  tab: Tab;
  guest: Guest;
  mine: Mine;
  pay: Pay;
  wallets: Wallets;
  balance: Balance | null;
  rates: Rates | null;
  /**
   * The contract that vouches for people's own numbers here. Null where there is none: then
   * only made-up numbers can be had. It is a setting, and nothing changes it.
   */
  telegram: string | null;
  /** The same for the numbers of the practice login. Null where there is no such login. */
  practice: string | null;
  people: Readonly<Record<string, Known>>;
  orders: readonly StandingOrder[];
  guide: Guide;
  incoming: Incoming;
  /** Newest first. In memory only: closing the page clears it. */
  activity: readonly ActivityItem[];
  nextId: number;
}
