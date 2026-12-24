/** The state a visit starts from. */
import { CURRENCIES, type Currency } from "../money";
import { DEFAULT_COUNTRY, entryToE164, splitE164, type CountryCode } from "../phone";
import type { Guide, Incoming, Pay, Prefill, State, Wallets } from "./types";

/** The Pay side starts on the fictional sample payee, +44 7700 900 100. */
export const SAMPLE_E164 = "+447700900100";
export const DEFAULT_AMOUNT = 1;
export const MIN_AMOUNT = 1;
export const MAX_AMOUNT = 100;

/** Once a month, for as long as one permission may last on the network: five payments. */
export const REPEAT_TIMES = 5;
export const REPEAT_EVERY_SECONDS = 30 * 86_400;

/** Sets the entry and starts a new lookup when the number is complete. */
export function withEntry(pay: Pay, country: CountryCode, national: string, prefill: Prefill): Pay {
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

export function freshPay(e164: string, prefill: Prefill, seq: number, currency: Currency): Pay {
  const { country, national } = splitE164(e164, DEFAULT_COUNTRY);
  const empty: Pay = {
    country,
    national,
    prefill,
    amount: DEFAULT_AMOUNT,
    currency,
    note: "",
    lookup: { status: "incomplete" },
    tray: { kind: "closed" },
    seq,
  };
  return withEntry(empty, country, national, prefill);
}

export function nothingReceived(): Incoming {
  return { items: [], totals: { USDC: 0, XLM: 0 }, watcher: "idle", lastArrivedId: null };
}

export function freshGuide(): Guide {
  return {
    done: {
      link: false,
      receive: false,
      move: false,
      again: false,
      unlink: false,
      blocked: false,
    },
    hidden: false,
    seen: null,
    afterMove: null,
  };
}

/** Paying starts from our test wallet, with none of the person's own opened. */
function noWallets(): Wallets {
  return {
    source: "test",
    passkey: null,
    connected: null,
    search: { status: "idle" },
    ask: { status: "idle" },
  };
}

export function createInitialState(): State {
  return {
    tab: "mine",
    guest: { phase: "idle", owner: null, payer: null, dollars: null },
    mine: { kind: "start" },
    pay: freshPay(SAMPLE_E164, "sample", 0, CURRENCIES[0]!),
    wallets: noWallets(),
    balance: null,
    rates: null,
    telegram: null,
    practice: null,
    people: {},
    orders: [],
    guide: freshGuide(),
    incoming: nothingReceived(),
    activity: [],
    nextId: 1,
  };
}
