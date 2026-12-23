/**
 * How often one caller may ask, for the services that answer about phone numbers: in memory,
 * one set of counters per running copy of a service.
 *
 * Stand-in: the full product keeps its counters in a store that every copy shares. These live
 * in one process, start again when it restarts and are not shared. They slow one caller down;
 * they do not stop a determined one with many machines or many networks.
 */
const MAX_KEYS = 10_000;
/** Every key that no longer fits is counted together under this one. */
const OVERFLOW = "overflow";
/**
 * How many callers a whole IPv6 /48 can be at most. One /64 is one caller, but many hosts hand
 * a single customer a /48, and that holds 65,536 of them. Counted only one by one, that customer
 * could use up what everybody shares. A phone network gives every phone a /64 of its own,
 * though, so a /48 can also be thousands of people. It therefore gets more than one caller
 * does, and far less than its /64 would get one by one.
 */
const NETWORK_CALLERS = 10;

/**
 * Who asks, the way a limit counts them. `key` is the one caller. `network` is the wider
 * network around it, which is counted as well, where there is one. See `clientKey`.
 */
export type Caller = { key: string; network?: string };

/** So many in a window for each key. */
class Counters {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
    private readonly maxKeys: number,
  ) {}

  /** Whether `key` has a counter that is still running. */
  has(key: string, now: number): boolean {
    const known = this.hits.get(key);
    return known !== undefined && known.resetAt > now;
  }

  /** Returns 0 when allowed, otherwise the seconds to wait. */
  take(key: string, now: number): number {
    const known = this.hits.get(key);
    if (known && known.resetAt > now) return this.count(known, now);

    if (!known && this.hits.size >= this.maxKeys) {
      for (const [k, v] of this.hits) if (v.resetAt <= now) this.hits.delete(k);
      // Still full of live counters. Dropping them would hand a fresh allowance to whoever
      // filled the table, so newcomers share one allowance until some of them run out.
      if (this.hits.size >= this.maxKeys && key !== OVERFLOW) return this.take(OVERFLOW, now);
    }
    this.hits.set(key, { count: 1, resetAt: now + this.windowMs });
    return 0;
  }

  private count(entry: { count: number; resetAt: number }, now: number): number {
    if (entry.count >= this.max) return Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    entry.count += 1;
    return 0;
  }
}

export class WindowLimiter {
  private readonly callers: Counters;
  /** What each network has used, all its callers together. */
  private readonly networks: Counters;
  /** How many callers of each network were given a counter of their own. */
  private readonly places: Counters;

  constructor(max: number, windowMs: number, maxKeys = MAX_KEYS) {
    this.callers = new Counters(max, windowMs, maxKeys);
    this.networks = new Counters(max * NETWORK_CALLERS, windowMs, maxKeys);
    this.places = new Counters(NETWORK_CALLERS, windowMs, maxKeys);
  }

  /**
   * Returns 0 when allowed, otherwise the seconds to wait.
   *
   * A caller with a network is counted twice: by itself, and with everybody else in that
   * network, who together get what NETWORK_CALLERS callers get. Its own count comes first, so
   * what one caller is refused does not use up what the others in its network have left.
   */
  take(who: string | Caller, now = Date.now()): number {
    const { key, network }: Caller = typeof who === "string" ? { key: who } : who;
    if (network === undefined) return this.callers.take(key, now);

    // Only so many callers of one network get a counter of their own in a window. Without that,
    // one network could fill the table with its counters, and everybody new would share one
    // allowance. The callers beyond them are held by what their network gets as a whole.
    if (this.callers.has(key, now) || this.places.take(network, now) === 0) {
      const wait = this.callers.take(key, now);
      if (wait) return wait;
    }
    return this.networks.take(network, now);
  }
}

/**
 * An IPv6 address as its first 64 bits, with the first 48 as the network around them. One
 * household, one phone or one server is handed a whole /64, so every address in it is the same
 * caller. Anything else comes back as it is and has no network: one IPv4 address is one caller.
 */
function callerAt(ip: string): Caller {
  const address = ip
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/%.*$/, "");
  if (!address.includes(":")) return { key: address };
  // An IPv4 address in IPv6 clothes, for example ::ffff:203.0.113.7.
  const v4 = /(\d{1,3}(?:\.\d{1,3}){3})$/.exec(address)?.[1];
  if (v4) return { key: v4 };
  const [left = "", right] = address.split("::") as [string, string | undefined];
  const head = left ? left.split(":") : [];
  const tail = right ? right.split(":") : [];
  const gap = right === undefined ? 0 : Math.max(0, 8 - head.length - tail.length);
  const groups = [...head, ...Array<string>(gap).fill("0"), ...tail];
  const first = (count: number) =>
    groups
      .slice(0, count)
      .map((group) => group.replace(/^0+(?=.)/, ""))
      .join(":");
  return { key: `${first(4)}::/64`, network: `${first(3)}::/48` };
}

/**
 * Who is asking, for a limit: the connecting IP when the platform provides one (Cloudflare's
 * header first, then the one other hosts set), with IPv6 addresses grouped by network.
 */
export function clientKey(headers: Headers): Caller {
  return callerAt(headers.get("cf-connecting-ip") ?? headers.get("x-real-ip") ?? "local");
}

/**
 * The limit on finding out about phone numbers. There are only so many numbers, and what keeps
 * somebody from working through all of them is how often they may ask. A person asks a few
 * times a day, an app that pays a list of people some hundred times. A whole /48 gets ten times
 * what one caller gets: 600 a minute, a tenth of what everybody shares, and 20,000 a day.
 *
 * Returns a function that gives 0 when the caller may ask now, otherwise the seconds to wait.
 */
export function questionLimit(): (caller: string | Caller) => number {
  const perMinute = new WindowLimiter(60, 60_000);
  const perDay = new WindowLimiter(2_000, 24 * 60 * 60_000);
  const everybody = new WindowLimiter(6_000, 60_000);
  return (caller) => perMinute.take(caller) || perDay.take(caller) || everybody.take("all");
}

/**
 * One allowance for every way of asking: the blind lookup, the lookup by number and the one a
 * wallet makes. Services that run in one process share it.
 */
export const waitBeforeAsking = questionLimit();
