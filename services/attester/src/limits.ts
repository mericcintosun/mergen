/**
 * In-memory, per-isolate rate limiter.
 *
 * Stand-in: the full product keeps per-client counters in a Durable Object for 24 hours.
 * This counter lives in one Worker isolate's memory, resets when the isolate restarts and
 * is not shared between isolates. It is enough to show the behaviour locally, nothing more.
 */
export class WindowLimiter {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}

  /** Returns 0 when allowed, otherwise the seconds to wait. */
  take(key: string, now = Date.now()): number {
    const entry = this.hits.get(key);
    if (!entry || entry.resetAt <= now) {
      if (this.hits.size > 10_000) this.hits.clear();
      this.hits.set(key, { count: 1, resetAt: now + this.windowMs });
      return 0;
    }
    if (entry.count >= this.max) return Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    entry.count += 1;
    return 0;
  }
}

/**
 * The client key for a limit: the connecting IP when the platform provides one
 * (Cloudflare's header first, then the one other hosts set).
 */
export function clientKey(headers: Headers): string {
  return headers.get("cf-connecting-ip") ?? headers.get("x-real-ip") ?? "local";
}
