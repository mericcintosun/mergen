/**
 * What payments can be made in, and sums of them. Pure helpers, no logging.
 *
 * "USDC" is a digital dollar. The screens never use that name: they write "$" and say dollars.
 */

export type Currency = "USDC" | "XLM";

/** What payments can do in this build. It follows from the settings, see payTerms(). */
export interface PayTerms {
  /** What a payment can be in, the usual one first. */
  currencies: readonly Currency[];
  /** The longest note a payment can carry, in bytes. */
  noteBytes: number;
}

/** Plain payments: XLM only, with a note that fits a Stellar text memo. */
export const PLAIN_TERMS: PayTerms = { currencies: ["XLM"], noteBytes: 28 };

/** The longest note in a payment through the pay contract (MAX_NOTE_BYTES in contracts/pay). */
const CHECKED_NOTE_BYTES = 64;

/** The terms that go with the settings: more is possible through the pay contract. */
export function payTerms(pay: { assets: ReadonlyArray<{ code: string }> } | null): PayTerms {
  if (!pay) return PLAIN_TERMS;
  const currencies = (["USDC", "XLM"] as const).filter((code) =>
    pay.assets.some((asset) => asset.code === code),
  );
  return { currencies, noteBytes: CHECKED_NOTE_BYTES };
}

/** Both currencies have seven decimal places, so sums are kept in that smallest unit. */
const UNITS = 10_000_000;

/** Parses a 7-decimal amount string from the network into units, without float error. */
export function toUnits(amount: string): number {
  const [whole = "0", frac = ""] = amount.trim().split(".");
  const w = Number.parseInt(whole || "0", 10);
  const f = Number.parseInt((frac + "0000000").slice(0, 7), 10);
  if (Number.isNaN(w) || Number.isNaN(f)) return 0;
  return w * UNITS + f;
}

export function fromUnits(units: number): number {
  return units / UNITS;
}

/** An amount as it is written: "$5", "$1.50" or "5 XLM". */
export function formatMoney(value: string | number, currency: Currency, locale = "en"): string {
  const n = typeof value === "string" ? Number(value) : value;
  if (!Number.isFinite(n)) return String(value);
  const text = new Intl.NumberFormat(locale, MONEY_FORMAT[currency]).format(n);
  return currency === "XLM" ? `${text}\u00a0XLM` : text;
}

/** The number itself. For XLM the name follows it, so that it can be set smaller. */
export const MONEY_FORMAT: Record<Currency, Intl.NumberFormatOptions> = {
  USDC: {
    style: "currency",
    currency: "USD",
    trailingZeroDisplay: "stripIfInteger",
    maximumFractionDigits: 7,
  },
  XLM: { maximumFractionDigits: 7 },
};
