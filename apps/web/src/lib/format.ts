/**
 * Display formatting. Pure functions, no logging: phone numbers passed here
 * stay in memory and are never written anywhere.
 */
import type { CountryCode } from "libphonenumber-js";
import { currentLocale } from "@/i18n/locale";

const NBSP = "\u00a0";

/**
 * What takes the rules of every country to know. They are large, so this file does not bring them
 * along: the pages of the site show made-up British numbers only, and those are written here by
 * hand. The app loads lib/phone-library.ts, which hands them over.
 */
export interface PhoneLibrary {
  /** Calling code with a plus, e.g. "+44". */
  callingCode: (country: CountryCode) => string;
  /** The groups a country's digits are written in, or null when it cannot say. */
  groups: (country: CountryCode, digits: string) => string[] | null;
  /** A whole number taken apart, or null when it is not one. */
  parts: (e164: string) => { code: string; country?: CountryCode; national: string } | null;
}

let library: PhoneLibrary | null = null;

export function learnPhones(given: PhoneLibrary): void {
  library = given;
}

/** Split a string of digits into groups of the given sizes; the rest goes in the last group. */
function group(digits: string, sizes: number[]): string[] {
  const out: string[] = [];
  let i = 0;
  for (const size of sizes) {
    if (i >= digits.length) break;
    out.push(digits.slice(i, i + size));
    i += size;
  }
  if (i < digits.length) out.push(digits.slice(i));
  return out;
}

/**
 * Digit groups for a national number, also while it is being typed.
 * UK mobiles read 4-3-3 (7700 900 214), or 5-3-3 with the leading zero
 * (07700 900 214). An unfinished international prefix ("+9") stays as typed.
 */
export function nationalGroups(country: CountryCode, national: string): string[] {
  const digits = national.replace(/\D/g, "");
  if (national.startsWith("+")) return [`+${digits}`];
  if (!digits) return [];
  if (country === "GB" && digits.startsWith("7")) return group(digits, [4, 3, 3]);
  if (country === "GB" && digits.startsWith("07")) return group(digits, [5, 3, 3]);

  return library?.groups(country, digits) ?? [digits];
}

/** Calling code with a plus, e.g. "+44". */
export function callingCode(country: CountryCode): string {
  return country === "GB" ? "+44" : (library?.callingCode(country) ?? "+");
}

/** A demo number: +44 7700 900 and up to three more digits. */
const DEMO = /^\+44(7700900\d{0,3})$/;

/** Phone number parts: calling code and national digit groups. */
export function phoneParts(e164: string): { code: string; groups: string[] } {
  const demo = DEMO.exec(e164);
  if (demo) return { code: "+44", groups: nationalGroups("GB", demo[1]!) };
  const parts = library?.parts(e164);
  if (!parts) return { code: "+", groups: group(e164.replace(/\D/g, ""), [3, 3, 4]) };
  const { code, country, national } = parts;
  return { code, groups: country ? nationalGroups(country, national) : group(national, [3, 3, 4]) };
}

/** "+44 7700 900 214" (no-break spaces so it never wraps mid-number). */
export function formatPhone(e164: string): string {
  const { code, groups } = phoneParts(e164);
  return [code, ...groups].join(NBSP);
}

/** Screen-reader form: digits read one by one, groups separated by commas. */
export function phoneForSpeech(e164: string): string {
  const { code, groups } = phoneParts(e164);
  const spell = (s: string) => s.split("").join(" ");
  return [`+ ${spell(code.replace("+", ""))}`, ...groups.map(spell)].join(", ");
}

/** National part formatted while typing. */
export function formatNational(country: CountryCode, national: string): string {
  return nationalGroups(country, national).join(" ");
}

/** "…7QK4": the last characters of a Stellar address, the safety cue on every confirm. */
export function addressEnding(address: string, length = 4): string {
  return `…${address.slice(-length)}`;
}

/** "GABC…XYZ4": a short address with a middle ellipsis. */
export function shortAddress(address: string, head = 4, tail = 4): string {
  if (address.length <= head + tail + 1) return address;
  return `${address.slice(0, head)}…${address.slice(-tail)}`;
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 24 * 3600],
  ["month", 30 * 24 * 3600],
  ["week", 7 * 24 * 3600],
  ["day", 24 * 3600],
  ["hour", 3600],
  ["minute", 60],
  ["second", 1],
];

/** "3 days ago", "in 5 minutes", "now" through Intl.RelativeTimeFormat. */
export function relativeTime(
  date: Date,
  now: Date = new Date(),
  locale: string = currentLocale(),
): string {
  const seconds = Math.round((date.getTime() - now.getTime()) / 1000);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const abs = Math.abs(seconds);
  if (abs < 45) return rtf.format(0, "second");
  for (const [unit, size] of UNITS) {
    if (abs >= size || unit === "second") {
      return rtf.format(Math.round(seconds / size), unit);
    }
  }
  return rtf.format(0, "second");
}

/** Remaining time as "23 h 59 min" / "4 min" / "12 s" (Intl unit formatting). */
export function formatDuration(ms: number, locale: string = currentLocale()): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const unit = (value: number, u: "hour" | "minute" | "second") =>
    new Intl.NumberFormat(locale, { style: "unit", unit: u, unitDisplay: "narrow" }).format(value);
  if (h > 0) return `${unit(h, "hour")} ${unit(m, "minute")}`;
  if (m > 0) return `${unit(m, "minute")}`;
  return unit(s, "second");
}
