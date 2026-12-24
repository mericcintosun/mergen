/**
 * Time helpers for the copy. Relative times come from Intl.RelativeTimeFormat in the language
 * of the page; the result goes into the words as {{ago}}.
 */
import { formatLocale } from "@/i18n/locale";

export const NEW_NUMBER_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const JUST_NOW_MS = 60 * 1000;

/** True when the record's current owner has held it for less than 7 days. */
export function isNewNumber(ownerSince: string, now: number): boolean {
  const since = Date.parse(ownerSince);
  if (Number.isNaN(since)) return true;
  return now - since < NEW_NUMBER_WINDOW_MS;
}

/** True once a link has ended: from that second on nobody can pay the number. */
export const hasEnded = (until: string, now: number): boolean => Date.parse(until) <= now;

/** True when the time is under a minute old (use the "just now" copy). */
export function isJustNow(iso: string, now: number): boolean {
  const at = Date.parse(iso);
  return Number.isNaN(at) || now - at < JUST_NOW_MS;
}

/** "3 minutes ago", "2 days ago". */
export function relativeAgo(iso: string, now: number): string {
  const relative = new Intl.RelativeTimeFormat(formatLocale(), { numeric: "auto" });
  const at = Date.parse(iso);
  const diffSeconds = Math.round(((Number.isNaN(at) ? now : at) - now) / 1000);
  const abs = Math.abs(diffSeconds);
  if (abs < 60) return relative.format(diffSeconds, "second");
  if (abs < 3600) return relative.format(Math.round(diffSeconds / 60), "minute");
  if (abs < 86400) return relative.format(Math.round(diffSeconds / 3600), "hour");
  return relative.format(Math.round(diffSeconds / 86400), "day");
}

/** Whole hours, minutes and seconds left until an ISO time or epoch ms. */
export function remaining(
  until: string | number,
  now: number,
): { totalMs: number; hours: number; minutes: number; seconds: number } {
  const end = typeof until === "number" ? until : Date.parse(until);
  const totalMs = Math.max(0, (Number.isNaN(end) ? now : end) - now);
  const totalSeconds = Math.ceil(totalMs / 1000);
  return {
    totalMs,
    hours: Math.floor(totalSeconds / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60,
  };
}
