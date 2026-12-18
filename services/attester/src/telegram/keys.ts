/**
 * The public keys that Telegram signs its login answers with, read from Telegram and kept.
 *
 * Answers are sent here by strangers, and each names the key it was signed with. A name that
 * is not in the list may mean that Telegram has a new key, so the list is read again, but not
 * more than once a minute: made-up names cannot turn this service into a load on Telegram.
 */
export const TELEGRAM_KEYS_URL = "https://oauth.telegram.org/.well-known/jwks.json";

const KEEP_MS = 6 * 3600_000;
const RETRY_MS = 60_000;
const TIMEOUT_MS = 5_000;

export type PublicKey = { kid: string; kty: string; n?: string; e?: string };

export class TelegramKeys {
  private keys: PublicKey[] = [];
  private readAt = 0;
  private triedAt = 0;

  constructor(private readonly url: string) {}

  /** The key with this name, null when Telegram has none, "unavailable" when it cannot be asked. */
  async find(kid: string, now = Date.now()): Promise<PublicKey | null | "unavailable"> {
    const known = () => this.keys.find((key) => key.kid === kid) ?? null;
    const fresh = now - this.readAt < KEEP_MS;
    if (fresh && known()) return known();
    if (now - this.triedAt >= RETRY_MS) await this.read(now);
    // A list that could not be read again is still Telegram's list: it only may be old.
    return this.keys.length > 0 ? known() : "unavailable";
  }

  private async read(now: number): Promise<void> {
    this.triedAt = now;
    try {
      const res = await fetch(this.url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      const body = (await res.json()) as { keys?: unknown };
      if (!res.ok || !Array.isArray(body.keys)) return;
      const keys = body.keys.filter(
        (key): key is PublicKey => typeof key?.kid === "string" && typeof key?.kty === "string",
      );
      if (keys.length === 0) return;
      this.keys = keys;
      this.readAt = now;
    } catch {
      // Offline for a moment: the keys that are known stay in use.
    }
  }
}

const lists = new Map<string, TelegramKeys>();

/** One list per address, shared by every request of this running copy. */
export function telegramKeys(url = TELEGRAM_KEYS_URL): TelegramKeys {
  let list = lists.get(url);
  if (!list) lists.set(url, (list = new TelegramKeys(url)));
  return list;
}
