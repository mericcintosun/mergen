/**
 * Display formatting. Pure functions, no logging: phone numbers passed here
 * stay in memory and are never written anywhere.
 */
import {
  AsYouType,
  getCountryCallingCode,
  parsePhoneNumberFromString,
  type CountryCode,
} from "libphonenumber-js";

const NBSP = " ";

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

/** The digit runs of a formatted number: "(212) 555-0100" gives 212, 555, 0100. */
function runs(formatted: string): string[] {
  return formatted.split(/\D+/).filter(Boolean);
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

  // libphonenumber groups national digits well only when they start with the
  // national prefix (0…, 8…, 1…). Typed without it, the same digits group well
  // as an international number, so that form is used with its calling code dropped.
  try {
    const typed = new AsYouType(country);
    const candidates = [runs(typed.input(digits))];
    if (!typed.isInternational() && typed.getNationalNumber() === digits) {
      const abroad = runs(new AsYouType().input(`+${getCountryCallingCode(country)}${digits}`));
      candidates.unshift(abroad.slice(1));
    }
    const fits = candidates.find((groups) => groups.length > 0 && groups.join("") === digits);
    if (fits) return fits;
  } catch {
    // The formatter fails on a few inputs (an exit code followed by a calling
    // code that does not exist). The digits are then shown as typed.
  }
  return [digits];
}

/** Calling code with a plus, e.g. "+44". */
export function callingCode(country: CountryCode): string {
  return `+${getCountryCallingCode(country)}`;
}

/** Phone number parts: calling code and national digit groups. */
export function phoneParts(e164: string): { code: string; groups: string[] } {
  const parsed = parsePhoneNumberFromString(e164);
  if (!parsed) {
    const digits = e164.replace(/\D/g, "");
    return { code: "+", groups: group(digits, [3, 3, 4]) };
  }
  // Demo numbers (+44 7700 900 xxx) are "possible" but not "valid", so
  // libphonenumber leaves .country empty; fall back to the first possible one.
  const country = parsed.country ?? parsed.getPossibleCountries()[0];
  const national = parsed.nationalNumber;
  const groups = country ? nationalGroups(country, national) : group(national, [3, 3, 4]);
  return { code: `+${parsed.countryCallingCode}`, groups };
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
export function relativeTime(date: Date, now: Date = new Date(), locale = "en"): string {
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
export function formatDuration(ms: number, locale = "en"): string {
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

/** XLM amount: Horizon's 7-decimal strings ("1.0000000") become "1". */
export function formatXlm(value: string | number, locale = "en"): string {
  const n = typeof value === "string" ? Number(value) : value;
  if (!Number.isFinite(n)) return String(value);
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 7 }).format(n);
}

/** "1 XLM". */
export function formatXlmWithUnit(value: string | number, locale = "en"): string {
  return `${formatXlm(value, locale)}${NBSP}XLM`;
}
