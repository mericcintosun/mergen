/** Everything that can happen: what the person does, and what the effects report back. */
import type { CountryCode } from "../phone";
import type { Currency } from "../money";
import type {
  ConnectedWallet,
  Wallet,
  WalletFailure,
  WalletKind,
  WalletOption,
  WalletPurpose,
} from "../wallets/types";
import type {
  AfterMove,
  Balance,
  ChangeFailure,
  GuideStep,
  KeepFailure,
  Known,
  Login,
  LoginQuestion,
  LookupResult,
  NumberSource,
  OrderLink,
  PasskeyFailure,
  Rates,
  ReaderId,
  ReaderStatus,
  RecallFailure,
  RecordInfo,
  SendFailure,
  SendStage,
  SetupFailure,
  SetupStage,
  StandingOrder,
  Tab,
  Trial,
  WatcherStatus,
} from "./types";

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

/** What the person presses, types and chooses. */
type Action =
  | { type: "TAB_CHANGED"; tab: Tab }
  /** Start: a wallet, a number and the link between them. */
  | { type: "SETUP_STARTED"; how: WalletKind; source?: NumberSource; wallet?: Wallet }
  /** With which login the person goes on, when there are two. */
  | { type: "LOGIN_CHOSEN"; login: Login }
  | { type: "SETUP_RETRY" }
  /** Back to the first screen after setting up did not work. */
  | { type: "SETUP_LEFT" }
  /** pick: a wallet that this device does not know of, from the browser's list of passkeys. */
  | { type: "OPEN_REQUESTED"; pick?: boolean }
  | { type: "RECALL_REQUESTED" }
  /** "Start without it" on the screen that asks for the passkey. */
  | { type: "OPEN_SKIPPED" }
  /** "Keep it longer": the same number and the same wallet, linked once more. */
  | { type: "KEEP_REQUESTED" }
  | { type: "MOVE_REQUESTED"; to: Wallet | null }
  | { type: "UNLINK_REQUESTED" }
  | { type: "PAY_OWN" }
  | { type: "PAY_AGAIN" }
  | { type: "PAY_SAMPLE" }
  | { type: "KEYPAD_DIGIT"; digit: string }
  | { type: "KEYPAD_BACKSPACE" }
  | { type: "KEYPAD_CLEAR" }
  | { type: "ENTRY_PASTED"; country: CountryCode; national: string }
  | { type: "COUNTRY_CHANGED"; country: CountryCode }
  | { type: "AMOUNT_CHANGED"; amount: number }
  | { type: "NOTE_CHANGED"; note: string }
  | { type: "CURRENCY_CHOSEN"; currency: Currency }
  | { type: "SOURCE_CHOSEN"; source: WalletKind }
  | { type: "REVIEW"; now: number }
  /** "It is the right person", after the number had gone to somebody else. */
  | { type: "PERSON_CONFIRMED" }
  | { type: "SEND_CONFIRMED" }
  | { type: "SEND_RETRY" }
  | { type: "SEND_STOPPED"; at: number }
  | { type: "SEND_FROM_TEST"; now: number }
  /** After a payment in dollars could not be made: the same payment in XLM, to be confirmed. */
  | { type: "SEND_IN_XLM" }
  | { type: "TRAY_CLOSED" }
  | { type: "DIFFERENT_NUMBER" }
  | { type: "LOOKUP_RETRY" }
  | { type: "WALLET_ASK_LEFT" }
  | { type: "REPEAT_REQUESTED" }
  | { type: "ORDER_STOP_REQUESTED"; id: string }
  /** "Send both", after a change of wallets. */
  | { type: "AFTER_MOVE_REQUESTED" }
  | { type: "GUIDE_SEEN"; step: GuideStep }
  | { type: "GUIDE_HIDDEN" }
  | { type: "GUIDE_SHOWN" }
  | { type: "GUIDE_RESTARTED" }
  | { type: "START_OVER" };

/** What really happened, as the effects report it. */
type Report =
  | { type: "GUEST_STEP"; step: "keys" | "funding" }
  | { type: "GUEST_READY"; owner: string; payer: string; dollars: boolean }
  | { type: "GUEST_FAILED"; at: number }
  /** A wallet made on this device earlier is waiting for its passkey. */
  | { type: "SAVED_WALLET_FOUND" }
  /**
   * remembered: this device had a note that says which number it has, or that it has none.
   * lost: the number in that note does not lead to this wallet any more.
   */
  | { type: "OPENED"; address: string; remembered: boolean; lost?: boolean }
  | { type: "OPEN_FAILED"; reason: PasskeyFailure }
  | { type: "RECALL_FAILED"; reason: RecallFailure }
  | { type: "SETUP_STAGE"; stage: SetupStage }
  | { type: "SETUP_WALLET"; wallet: Wallet }
  | { type: "SETUP_NUMBER"; number: string }
  /** The person can log in now. `practice`: also with the practice login, where there is one. */
  | { type: "PROOF_ASKED"; clientId: string; nonce: string; practice?: LoginQuestion | null }
  /** A practice number that nobody uses right now, for whoever takes the practice login. */
  | { type: "PRACTICE_NUMBER"; number: string }
  /** Telegram has answered, and this device begins to check that. It can take minutes. */
  | { type: "PROOF_STARTED"; at: number }
  /** Asked for their own number, the person took a made-up one instead. */
  | { type: "MADE_UP_CHOSEN" }
  /** What an earlier visit remembered about the numbers this wallet has paid. */
  | { type: "PEOPLE_READ"; people: Readonly<Record<string, Known>> }
  /** restored: the link was there already and has just been read back. */
  | {
      type: "SETUP_DONE";
      number: string;
      source: NumberSource;
      record: RecordInfo;
      wallet: Wallet;
      href?: string;
      restored?: boolean;
      at: number;
    }
  | { type: "SETUP_FAILED"; reason: SetupFailure; retryAfter?: number | null; at: number }
  /** `asked` is the wallet that has to approve now, while the stage is "approve". */
  | { type: "CHANGE_STAGE"; stage: SetupStage; asked: Wallet | null }
  | { type: "CHANGE_STOPPED" }
  /** The person left Telegram without an answer. Nothing was changed, and they know it. */
  | { type: "KEEP_LEFT" }
  | { type: "KEEP_DONE"; record: RecordInfo; href?: string; at: number }
  | { type: "KEEP_FAILED"; reason: KeepFailure; retryAfter?: number | null; at: number }
  /** kept: our test wallet has a payment that it approved for the wallet before this one. */
  | {
      type: "MOVE_DONE";
      wallet: Wallet;
      record: RecordInfo;
      href?: string;
      kept?: boolean;
      at: number;
    }
  | { type: "AFTER_MOVE_RESULT"; which: keyof AfterMove; trial: Trial; at: number }
  | { type: "UNLINK_DONE"; unlinkedAt: string; href?: string; at: number }
  | { type: "CHANGE_FAILED"; reason: ChangeFailure }
  | { type: "READER_STARTED"; id: ReaderId }
  | { type: "READER_RESULT"; id: ReaderId; status: Exclude<ReaderStatus, "checking"> }
  | { type: "LOOKUP_RESULT"; seq: number; result: LookupResult; at: number }
  | { type: "SEND_STAGE"; stage: SendStage }
  /** The check made inside the payment did not find the recipient the person confirmed. */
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
  | { type: "WALLET_CONNECTED"; wallet: ConnectedWallet; purpose: WalletPurpose }
  | { type: "WALLET_ASK_FAILED"; wallet: WalletOption; reason: WalletFailure }
  | { type: "BALANCE_READ"; balance: Balance | null }
  | { type: "RATES_READ"; rates: Rates }
  | { type: "ORDERS_READ"; orders: StandingOrder[] }
  /** How the number of each order stands, by the order's id. Read a moment after the orders. */
  | { type: "ORDER_LINKS_READ"; links: Readonly<Record<string, OrderLink>> }
  | { type: "ORDER_MADE"; order: StandingOrder }
  | { type: "ORDER_FAILED" }
  | { type: "ORDER_STOPPED"; id: string; href: string | null; at: number }
  | { type: "ORDER_STOP_FAILED"; id: string }
  | { type: "WATCHER_STATUS"; status: WatcherStatus }
  | {
      type: "PAYMENT_ARRIVED";
      payment: IncomingPaymentEvent;
      via: "stream" | "poll";
      href: string;
      at: number;
    };

export type Event = Action | Report;
