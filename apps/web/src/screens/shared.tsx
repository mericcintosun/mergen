/**
 * Small helpers shared by the screens: a ticking clock and short countdowns.
 * Nothing here stores or logs anything.
 */
import { useEffect, useState } from "react";
import type { TFunction } from "i18next";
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

/** "12:40" for a short countdown. */
export function clockText(t: TFunction, until: number, now: number): string {
  const r = remaining(until, now);
  const minutes = r.hours * 60 + r.minutes;
  return t("time.remainingSeconds", { minutes, seconds: String(r.seconds).padStart(2, "0") });
}

/** "Expires in 24 hours", "Expires in 1 hour" or "Expires in 12 min", rounded up (at most 24 hours). */
export function expiresText(t: TFunction, until: string, now: number): string {
  const r = remaining(until, now);
  // Rounded up, but never above the 24-hour demo lifetime: a record written a few
  // seconds ahead of this device's clock still reads "24 hours", not "25".
  const hours = Math.min(24, Math.ceil(r.totalMs / 3_600_000));
  if (hours >= 2) return t("getPaid.expires", { hours });
  if (r.totalMs > 3_540_000) return t("getPaid.expiresHour");
  return t("getPaid.expiresMinutes", { minutes: Math.max(1, Math.ceil(r.totalMs / 60_000)) });
}
