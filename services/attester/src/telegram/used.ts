/**
 * The login answers that were already used, so that each works once. They are kept in memory
 * and only while they could still be used, so another running copy does not know them. That is
 * enough here: an answer is bound to one wallet, and using it again links the same number to
 * the same wallet.
 */
const MAX_KEPT = 10_000;

export class UsedOnce {
  private readonly until = new Map<string, number>();

  /** True the first time, false when `id` was already used. Times are unix seconds. */
  take(id: string, expiresAt: number, now: number): boolean {
    if (this.until.has(id)) return false;
    if (this.until.size >= MAX_KEPT) {
      for (const [known, end] of this.until) if (end <= now) this.until.delete(known);
      if (this.until.size >= MAX_KEPT) return false;
    }
    this.until.set(id, expiresAt);
    return true;
  }

  /** Makes `id` usable again, after a failure that was not the person's. */
  release(id: string): void {
    this.until.delete(id);
  }
}
