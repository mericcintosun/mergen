import { afterEach, describe, expect, it, vi } from "vitest";
import { clientKey, questionLimit, WindowLimiter } from "./index";

const MINUTE = 60_000;

describe("WindowLimiter", () => {
  it("allows so many in a window, says how long to wait, then starts again", () => {
    const limiter = new WindowLimiter(2, MINUTE);
    expect(limiter.take("a", 0)).toBe(0);
    expect(limiter.take("a", 1_000)).toBe(0);
    expect(limiter.take("a", 2_000)).toBe(58);
    expect(limiter.take("b", 2_000)).toBe(0);
    expect(limiter.take("a", MINUTE)).toBe(0);
  });

  it("keeps the counters of others when somebody floods it with new keys", () => {
    const limiter = new WindowLimiter(1, MINUTE, 3);
    expect(limiter.take("victim", 0)).toBe(0);
    for (let i = 0; i < 50; i++) limiter.take(`flood-${i}`, 1);
    // Before, a full table was emptied, and everyone who had used their allowance got a new one.
    expect(limiter.take("victim", 2)).toBeGreaterThan(0);
    // Newcomers share what is left until the window is over.
    expect(limiter.take("late", 3)).toBeGreaterThan(0);
    expect(limiter.take("late", MINUTE + 1)).toBe(0);
  });
});

describe("clientKey", () => {
  const key = (ip: string) => clientKey(new Headers({ "cf-connecting-ip": ip }));

  it("counts every address of one IPv6 network as one caller", () => {
    const home = "2001:db8:12:34::/64";
    for (const ip of [
      "2001:db8:12:34::1",
      "2001:0db8:0012:0034:aaaa:bbbb:cccc:dddd",
      "2001:DB8:12:34:0:0:0:9",
      "[2001:db8:12:34::1]",
    ]) {
      expect(key(ip), ip).toBe(home);
    }
    expect(key("2001:db8:12:35::1")).not.toBe(home);
    expect(key("::1")).toBe("0:0:0:0::/64");
  });

  it("leaves IPv4 addresses as they are, in both spellings", () => {
    expect(key("203.0.113.7")).toBe("203.0.113.7");
    expect(key("::ffff:203.0.113.7")).toBe("203.0.113.7");
  });

  it("prefers the platform's own header and has a name for no address", () => {
    expect(clientKey(new Headers({ "x-real-ip": "203.0.113.9" }))).toBe("203.0.113.9");
    expect(
      clientKey(new Headers({ "x-real-ip": "203.0.113.9", "cf-connecting-ip": "203.0.113.7" })),
    ).toBe("203.0.113.7");
    expect(clientKey(new Headers())).toBe("local");
  });
});

describe("questionLimit", () => {
  afterEach(() => vi.useRealTimers());

  it("gives one caller 60 a minute and 2,000 a day", () => {
    vi.useFakeTimers();
    const wait = questionLimit();
    let asked = 0;
    for (let minute = 0; minute < 40; minute++) {
      while (wait("a") === 0) asked++;
      if (minute === 0) expect(asked).toBe(60);
      vi.advanceTimersByTime(MINUTE);
    }
    expect(asked).toBe(2_000);
    expect(wait("a")).toBeGreaterThan(60 * 60);
    expect(wait("b")).toBe(0);
  });

  it("gives everybody together 6,000 a minute", () => {
    vi.useFakeTimers();
    const wait = questionLimit();
    for (let i = 0; i < 6_000; i++) expect(wait(`caller-${i % 200}`)).toBe(0);
    expect(wait("somebody new")).toBeGreaterThan(0);
    vi.advanceTimersByTime(MINUTE);
    expect(wait("somebody new")).toBe(0);
  });
});
