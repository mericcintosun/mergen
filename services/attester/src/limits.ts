/**
 * In-memory rate limits, one set per running copy of the service.
 *
 * Stand-in: the full product keeps its counters in a store that every copy shares. These live
 * in one process, start again when it restarts and are not shared. They slow one caller down;
 * they do not stop a determined one with many machines.
 */
const MAX_KEYS = 10_000;
/** Every key that no longer fits is counted together under this one. */
const OVERFLOW = "overflow";

export class WindowLimiter {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
    private readonly maxKeys = MAX_KEYS,
  ) {}

  /** Returns 0 when allowed, otherwise the seconds to wait. */
  take(key: string, now = Date.now()): number {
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

/**
 * The first 64 bits of an IPv6 address. One household or one server is handed a whole /64, so
 * every address in it is the same caller. Anything else comes back as it is.
 */
function network(ip: string): string {
  const address = ip
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/%.*$/, "");
  if (!address.includes(":")) return address;
  // An IPv4 address in IPv6 clothes, for example ::ffff:203.0.113.7.
  const v4 = /(\d{1,3}(?:\.\d{1,3}){3})$/.exec(address)?.[1];
  if (v4) return v4;
  const [left = "", right] = address.split("::") as [string, string | undefined];
  const head = left ? left.split(":") : [];
  const tail = right ? right.split(":") : [];
  const gap = right === undefined ? 0 : Math.max(0, 8 - head.length - tail.length);
  const groups = [...head, ...Array<string>(gap).fill("0"), ...tail];
  return `${groups
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
}

/**
 * The client key for a limit: the connecting IP when the platform provides one (Cloudflare's
 * header first, then the one other hosts set), with IPv6 addresses grouped by network.
 */
export function clientKey(headers: Headers): string {
  return network(headers.get("cf-connecting-ip") ?? headers.get("x-real-ip") ?? "local");
}
