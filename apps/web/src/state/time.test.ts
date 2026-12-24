import { afterEach, describe, expect, it } from "vitest";
import { setCurrentLocale } from "@/i18n/locale";
import { formatLocal, formatMoney } from "./money";
import { DAY, NOW, iso } from "./test-kit";
import { hasEnded, isJustNow, isNewNumber, relativeAgo, remaining } from "./time";

afterEach(() => setCurrentLocale("en"));

describe("how long a wallet has had a number", () => {
  it("is new for seven days, and when nobody can tell", () => {
    expect(isNewNumber(iso(NOW), NOW)).toBe(true);
    expect(isNewNumber(iso(NOW - 7 * DAY + 1), NOW)).toBe(true);
    expect(isNewNumber(iso(NOW - 7 * DAY), NOW)).toBe(false);
    expect(isNewNumber("not a time", NOW)).toBe(true);
  });
});

describe("the end of a link", () => {
  it("is over in the very second in which it ends, as on Stellar", () => {
    expect(hasEnded(iso(NOW + 1), NOW)).toBe(false);
    expect(hasEnded(iso(NOW), NOW)).toBe(true);
    expect(hasEnded(iso(NOW - DAY), NOW)).toBe(true);
  });
});

describe("how long ago something was", () => {
  it("is just now for a minute", () => {
    expect(isJustNow(iso(NOW - 59_999), NOW)).toBe(true);
    expect(isJustNow(iso(NOW - 60_000), NOW)).toBe(false);
    // A clock that is a little behind the network's is not in the past.
    expect(isJustNow(iso(NOW + 5_000), NOW)).toBe(true);
    expect(isJustNow("not a time", NOW)).toBe(true);
  });

  it("is said in whole minutes, hours and days", () => {
    const ago = (ms: number) => relativeAgo(iso(NOW - ms), NOW);
    expect(ago(5 * 60_000)).toBe("5 minutes ago");
    expect(ago(3 * 3_600_000)).toBe("3 hours ago");
    expect(ago(DAY)).toBe("yesterday");
    expect(ago(12 * DAY)).toBe("12 days ago");
  });
});

describe("what is left of a waiting time", () => {
  it("counts down to zero, and never below", () => {
    expect(remaining(NOW + 3_723_000, NOW)).toEqual({
      totalMs: 3_723_000,
      hours: 1,
      minutes: 2,
      seconds: 3,
    });
    expect(remaining(iso(NOW + 500), NOW).seconds).toBe(1);
    expect(remaining(NOW - 1, NOW)).toMatchObject({ totalMs: 0, seconds: 0 });
    expect(remaining("not a time", NOW).totalMs).toBe(0);
  });
});

describe("the language of the page", () => {
  it("is the one that times and amounts are written in", () => {
    expect(relativeAgo(iso(NOW - 5 * 60_000), NOW)).toBe("5 minutes ago");
    expect(formatMoney(1.5, "USDC")).toBe("$1.50");
    setCurrentLocale("tr");
    expect(relativeAgo(iso(NOW - 5 * 60_000), NOW)).toBe("5 dakika önce");
    expect(formatMoney(1.5, "USDC")).toBe("$1,50");
    expect(formatMoney(1234.5, "XLM")).toBe("1.234,5 XLM");
    expect(formatLocal(5, "EUR", { EUR: 1.25 })).toBe("€4");
    // A language that is asked for wins over it.
    expect(formatMoney(1.5, "USDC", "en")).toBe("$1.50");
  });

  it("is written the Latin American way in Spanish, until the device names a country", () => {
    setCurrentLocale("es");
    expect(relativeAgo(iso(NOW - 5 * 60_000), NOW)).toBe("hace 5 minutos");
    expect(relativeAgo(iso(NOW - DAY), NOW)).toBe("ayer");
    expect(formatMoney(1.5, "USDC")).toBe("USD\u00a01.50");
    expect(formatMoney(1234.5, "XLM")).toBe("1,234.5\u00a0XLM");
    // "$" alone would be the peso: the dollar is US$ or USD. Mexico writes the number the same way;
    // Colombia and Spain do not.
    setCurrentLocale("es", ["es-MX", "es"]);
    expect(formatMoney(1250.5, "USDC")).toBe("USD\u00a01,250.50");
    setCurrentLocale("es", ["en-US", "es-CO"]);
    expect(formatMoney(1250.5, "USDC")).toBe("US$\u00a01.250,50");
    expect(formatMoney(1234.5, "XLM")).toBe("1.234,5\u00a0XLM");
    expect(relativeAgo(iso(NOW - 5 * 60_000), NOW)).toBe("hace 5 minutos");
    setCurrentLocale("es", ["es-ES"]);
    expect(formatMoney(1.5, "USDC")).toBe("1,50\u00a0US$");
    // The device's country is asked only about its own language.
    setCurrentLocale("tr", ["es-CO", "tr"]);
    expect(formatMoney(1.5, "USDC")).toBe("$1,50");
  });
});
