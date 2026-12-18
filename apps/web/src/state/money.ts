/**
 * Amounts. A person always types dollars. What leaves the wallet is either dollars or the same
 * worth of XLM, at the live rate. Pure helpers, no logging.
 *
 * "USDC" is a digital dollar. The screens never use that name: they write "$" and say dollars.
 */
import { currentLocale } from "@/i18n/locale";

export type Currency = "USDC" | "XLM";

/** What a payment can be in, the usual one first. */
export const CURRENCIES: readonly Currency[] = ["USDC", "XLM"];

/** The longest note a payment can carry, in bytes (MAX_NOTE_BYTES in contracts/pay). */
export const NOTE_BYTES = 64;

/**
 * How far the worth of an XLM payment may be from the dollars the person typed when Stellar
 * makes the payment. Beyond it, Stellar refuses and nothing is sent.
 */
export const MAX_OFF_PERCENT = 1;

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

/**
 * How much of `currency` is worth `dollars`, or null without a rate for it. XLM is cut to two
 * decimals: nobody wants to read seven, and the difference is far below a cent's worth.
 */
export function amountFor(
  dollars: number,
  currency: Currency,
  dollarsPer: Readonly<Record<string, number>> | undefined,
): string | null {
  if (currency === "USDC") return String(dollars);
  const rate = dollarsPer?.XLM;
  if (!rate || !Number.isFinite(rate) || rate <= 0) return null;
  return (Math.round((dollars / rate) * 100) / 100).toFixed(2);
}

/** An amount as it is written: "$5", "$1.50" or "5 XLM" ("$1,50" in Turkish). */
export function formatMoney(
  value: string | number,
  currency: Currency,
  locale: string = currentLocale(),
): string {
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
    currencyDisplay: "narrowSymbol",
    trailingZeroDisplay: "stripIfInteger",
    maximumFractionDigits: 2,
  },
  XLM: { maximumFractionDigits: 2 },
};

/** The same amount in the money a person thinks in: "₺257", "€4.60". Rounded: it is a guide. */
export function formatLocal(
  dollars: number,
  code: string,
  dollarsPer: Readonly<Record<string, number>> | undefined,
  locale: string = currentLocale(),
): string | null {
  const rate = dollarsPer?.[code];
  if (!rate || !Number.isFinite(rate) || rate <= 0) return null;
  const value = dollars / rate;
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: code,
    currencyDisplay: "narrowSymbol",
    maximumFractionDigits: value >= 100 ? 0 : 2,
    minimumFractionDigits: 0,
  }).format(value);
}
