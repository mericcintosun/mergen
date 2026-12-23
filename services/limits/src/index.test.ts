import { afterEach, describe, expect, it, vi } from "vitest";
import { clientKey, questionLimit, WindowLimiter } from "./index";

const MINUTE = 60_000;

/** The caller behind an address, as a service sees it. */
const from = (ip: string) => clientKey(new Headers({ "cf-connecting-ip": ip }));
/** One address in /64 number `n` of the /48 number `site`. */
const inSite = (site: number, n: number) =>
  from(`2001:db8:${site.toString(16)}:${n.toString(16)}::1`);
/** How many /64 one /48 holds. */
const ALL = 65_536;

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

describe("WindowLimiter, when the callers of one /48 are counted together as well", () => {
  it("stops somebody who asks from every /64 of one /48", () => {
    const limiter = new WindowLimiter(2, MINUTE);
    let allowed = 0;
    for (let n = 0; n < ALL; n++) if (limiter.take(inSite(1, n), 0) === 0) allowed++;
    // What ten callers get. Before, it was what 65,536 callers get.
    expect(allowed).toBe(20);
    expect(limiter.take(inSite(1, 7), 30_000)).toBe(30);
    expect(limiter.take(inSite(1, 7), MINUTE)).toBe(0);
  });

  it("gives one /64 only what one caller gets, and leaves the rest to its neighbours", () => {
    const limiter = new WindowLimiter(2, MINUTE);
    expect(limiter.take(inSite(1, 1), 0)).toBe(0);
    expect(limiter.take(inSite(1, 1), 0)).toBe(0);
    // What it is refused is not taken from the others in its /48.
    for (let i = 0; i < 100; i++) expect(limiter.take(inSite(1, 1), 0)).toBeGreaterThan(0);
    let others = 0;
    for (let n = 2; n < 100; n++) if (limiter.take(inSite(1, n), 0) === 0) others++;
    expect(others).toBe(18);
  });

  it("keeps two /48 apart", () => {
    const limiter = new WindowLimiter(2, MINUTE);
    for (let n = 0; n < ALL; n++) limiter.take(inSite(1, n), 0);
    expect(limiter.take(inSite(1, 5), 1)).toBeGreaterThan(0);
    // The /48 next to it has all of its own allowance left.
    let allowed = 0;
    for (let n = 0; n < ALL; n++) if (limiter.take(inSite(2, n), 1) === 0) allowed++;
    expect(allowed).toBe(20);
  });

  it("does not let one /48 fill the table", () => {
    const limiter = new WindowLimiter(2, MINUTE, 50);
    for (let n = 0; n < ALL; n++) limiter.take(inSite(1, n), 0);
    // Before, every /64 left a counter behind, and all newcomers together got one allowance.
    for (let i = 0; i < 30; i++) {
      expect(limiter.take(from(`203.0.113.${i}`), 1)).toBe(0);
      expect(limiter.take(from(`203.0.113.${i}`), 1)).toBe(0);
    }
  });

  it("counts IPv4 addresses one by one as before, in both spellings", () => {
    const limiter = new WindowLimiter(2, MINUTE);
    // Neighbours are not counted together: each of them gets all of its own allowance.
    for (let i = 0; i < 256; i++) {
      expect(limiter.take(from(`203.0.113.${i}`), 0)).toBe(0);
      expect(limiter.take(from(`::ffff:203.0.113.${i}`), 0)).toBe(0);
      expect(limiter.take(from(`203.0.113.${i}`), 0)).toBe(60);
    }
  });
});

describe("clientKey", () => {
  it("counts every address of one IPv6 network as one caller", () => {
    const home = { key: "2001:db8:12:34::/64", network: "2001:db8:12::/48" };
    for (const ip of [
      "2001:db8:12:34::1",
      "2001:0db8:0012:0034:aaaa:bbbb:cccc:dddd",
      "2001:DB8:12:34:0:0:0:9",
      "[2001:db8:12:34::1]",
    ]) {
      expect(from(ip), ip).toStrictEqual(home);
    }
    // The /64 next door is another caller in the same /48.
    expect(from("2001:db8:12:35::1")).toStrictEqual({
      key: "2001:db8:12:35::/64",
      network: home.network,
    });
    expect(from("2001:db8:13:34::1").network).toBe("2001:db8:13::/48");
    expect(from("::1")).toStrictEqual({ key: "0:0:0:0::/64", network: "0:0:0::/48" });
  });

  it("leaves IPv4 addresses as they are, in both spellings", () => {
    expect(from("203.0.113.7")).toStrictEqual({ key: "203.0.113.7" });
    expect(from("::ffff:203.0.113.7")).toStrictEqual({ key: "203.0.113.7" });
  });

  it("prefers the platform's own header and has a name for no address", () => {
    expect(clientKey(new Headers({ "x-real-ip": "203.0.113.9" })).key).toBe("203.0.113.9");
    expect(
      clientKey(new Headers({ "x-real-ip": "203.0.113.9", "cf-connecting-ip": "203.0.113.7" })).key,
    ).toBe("203.0.113.7");
    expect(clientKey(new Headers())).toStrictEqual({ key: "local" });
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

  it("gives a whole /48 600 a minute and 20,000 a day, from however many /64 it asks", () => {
    vi.useFakeTimers();
    const wait = questionLimit();
    let asked = 0;
    let n = 0;
    for (let minute = 0; minute < 40; minute++) {
      for (let i = 0; i < 1_000; i++) if (wait(inSite(1, n++)) === 0) asked++;
      if (minute === 0) expect(asked).toBe(600);
      vi.advanceTimersByTime(MINUTE);
    }
    expect(asked).toBe(20_000);
    expect(wait(inSite(1, n))).toBeGreaterThan(60 * 60);
    expect(wait(inSite(2, 0))).toBe(0);
    expect(wait(from("203.0.113.7"))).toBe(0);
  });

  it("gives everybody together 6,000 a minute", () => {
    vi.useFakeTimers();
    const wait = questionLimit();
    for (let i = 0; i < 6_000; i++) expect(wait(`caller-${i % 200}`)).toBe(0);
    expect(wait("somebody new")).toBeGreaterThan(0);
    vi.advanceTimersByTime(MINUTE);
    expect(wait("somebody new")).toBe(0);
  });

  it("leaves the others nine tenths of that when one /48 asks all it can", () => {
    vi.useFakeTimers();
    const wait = questionLimit();
    let taken = 0;
    for (let n = 0; n < ALL; n++) if (wait(inSite(1, n)) === 0) taken++;
    // Before, 100 of its /64 took all 6,000, and nobody else could ask.
    expect(taken).toBe(600);
    for (let i = 0; i < 5_400; i++) expect(wait(from(`198.51.100.${i % 90}`))).toBe(0);
    expect(wait(from("203.0.113.7"))).toBeGreaterThan(0);
  });
});
