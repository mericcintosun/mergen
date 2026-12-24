import type { TFunction } from "i18next";
import { afterEach, describe, expect, it } from "vitest";
import { setCurrentLocale } from "@/i18n/locale";
import { agoText, clockText, dayText, endsText } from "./clock";

/** Gives back which words would be used, and with what. The words themselves may change. */
const t = ((key: string, values?: object) =>
  values ? `${key} ${JSON.stringify(values)}` : key) as unknown as TFunction;

const NOW = Date.parse("2026-12-17T12:00:00.000Z");
const HOUR = 3_600_000;
const iso = (at: number) => new Date(at).toISOString();

describe("when a link ends", () => {
  const ends = (ms: number) => endsText(t, iso(NOW + ms), NOW);

  it("is said in days, to the nearest one", () => {
    expect(ends(7 * 24 * HOUR - 60_000)).toBe('number.ends.days {"days":7}');
    expect(ends(7 * 24 * HOUR + 60_000)).toBe('number.ends.days {"days":7}');
    expect(ends(36 * HOUR)).toBe('number.ends.days {"days":2}');
    expect(ends(26 * HOUR)).toBe("number.ends.day");
    expect(ends(23.6 * HOUR)).toBe("number.ends.day");
  });

  it("is said in hours on the last day, and without a number at the end", () => {
    expect(ends(23.4 * HOUR)).toBe('number.ends.hours {"hours":23}');
    expect(ends(2 * HOUR)).toBe('number.ends.hours {"hours":2}');
    expect(ends(80 * 60_000)).toBe("number.ends.soon");
    expect(ends(-HOUR)).toBe("number.ends.soon");
  });
});

describe("a day", () => {
  afterEach(() => setCurrentLocale("en"));

  it("is written as people of that language write it", () => {
    const days = (["en", "es", "tr"] as const).map((language) => {
      setCurrentLocale(language);
      return dayText(NOW);
    });
    expect(days).toEqual(["December 17", "17 de diciembre", "17 Aralık"]);
    expect(dayText(iso(NOW))).toBe("17 Aralık");
  });
});

describe("a short wait", () => {
  it("counts down in minutes and two digits of seconds", () => {
    const clock = (ms: number) => clockText(t, NOW + ms, NOW);
    expect(clock(65_000)).toBe('time.remainingSeconds {"minutes":1,"seconds":"05"}');
    expect(clock(2 * HOUR)).toBe('time.remainingSeconds {"minutes":120,"seconds":"00"}');
    expect(clock(-1)).toBe('time.remainingSeconds {"minutes":0,"seconds":"00"}');
  });
});

describe("when something happened", () => {
  it("is just now at first, and then how long ago", () => {
    expect(agoText(t, iso(NOW - 10_000), NOW)).toBe("time.justNow");
    expect(agoText(t, iso(NOW - 180_000), NOW)).toBe("3 minutes ago");
  });
});
