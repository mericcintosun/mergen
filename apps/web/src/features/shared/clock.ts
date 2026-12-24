/**
 * Small helpers shared by the screens: a ticking clock and short countdowns.
 * Nothing here stores or logs anything.
 */
import { useEffect, useState } from "react";
import type { TFunction } from "i18next";
import { formatLocale } from "@/i18n/locale";
import { isJustNow, relativeAgo, remaining } from "@/state/time";

/** The current time, refreshed every `intervalMs` so relative times stay true. */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

/** "just now" or "3 minutes ago". */
export function agoText(t: TFunction, iso: string, now: number): string {
  return isJustNow(iso, now) ? t("time.justNow") : relativeAgo(iso, now);
}

/** "January 23", in the order that the language has. */
export function dayText(at: string | number): string {
  const day = new Intl.DateTimeFormat(formatLocale(), { day: "numeric", month: "long" });
  return day.format(new Date(at));
}

/** "12:40" for a short countdown. */
export function clockText(t: TFunction, until: number, now: number): string {
  const r = remaining(until, now);
  const minutes = r.hours * 60 + r.minutes;
  return t("time.remainingSeconds", { minutes, seconds: String(r.seconds).padStart(2, "0") });
}

const HOUR_MS = 3_600_000;

/** How long the link of a number still lasts: in days, in hours, or less than two hours. */
export function endsText(t: TFunction, until: string, now: number): string {
  const { totalMs } = remaining(until, now);
  // Rounded to the nearest day, so a link made a minute ago for a week says 7 and not 6 or 8.
  const days = Math.round(totalMs / (24 * HOUR_MS));
  if (days >= 2) return t("number.ends.days", { days });
  if (totalMs > 23.5 * HOUR_MS) return t("number.ends.day");
  const hours = Math.round(totalMs / HOUR_MS);
  return hours >= 2 ? t("number.ends.hours", { hours }) : t("number.ends.soon");
}
