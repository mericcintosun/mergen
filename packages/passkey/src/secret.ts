/**
 * The one place that holds a wallet's secrets, and the rules for how long.
 *
 * The seed of the account exists while one signature is made and is wiped right after. Only a
 * session keeps it longer, for a fixed time that cannot be more than MAX_SESSION_MS. Nothing
 * here returns it, stores it or writes it to a log.
 */
import { wipe, type Bytes } from "./bytes";
import { askPasskey, type CeremonyOptions } from "./ceremony";
import { addressOf, deriveKeys, signDigest, type DerivedKeys } from "./derive";
import { PasskeyError } from "./errors";

/** The longest a session can be. It is meant for a few steps in a row, not for a visit. */
export const MAX_SESSION_MS = 5 * 60_000;

export interface WalletSecret {
  /** The address the secrets belong to. */
  readonly address: string;
  /** The account's signature over a digest. Asks for the passkey unless a session is running. */
  sign(digest: Uint8Array, signal?: AbortSignal): Promise<Uint8Array>;
  /** The key for local data. Asks for the passkey only after `forget()`. */
  sealKey(): Promise<CryptoKey>;
  /** Zero ends a session and asks nobody. */
  session(ms: number, signal?: AbortSignal): Promise<void>;
  forget(): void;
}

/** Throws RangeError for a length that no session may have. */
export function checkSession(ms: number): void {
  if (!(ms >= 0 && ms <= MAX_SESSION_MS)) {
    throw new RangeError(`A session lasts between 0 and ${MAX_SESSION_MS} milliseconds.`);
  }
}

/**
 * Takes over `keys`, fresh from the passkey `credentialId`. The seed is wiped at once, unless
 * `sessionMs` keeps it for the steps that follow.
 */
export function holdSecret(
  credentialId: string,
  keys: DerivedKeys,
  ceremony: Pick<CeremonyOptions, "rpId" | "timeout">,
  sessionMs: number,
): WalletSecret {
  const address = addressOf(keys.seed);
  let sealKey: CryptoKey | null = keys.sealKey;
  let held: { seed: Bytes; timer: ReturnType<typeof setTimeout> } | null = null;

  function endSession(): void {
    if (!held) return;
    wipe(held.seed);
    clearTimeout(held.timer);
    held = null;
    globalThis.removeEventListener?.("pagehide", endSession);
  }

  function startSession(seed: Bytes, ms: number): void {
    endSession();
    held = { seed, timer: setTimeout(endSession, ms) };
    // A page that the browser puts aside for the back button keeps its memory. Not this.
    globalThis.addEventListener?.("pagehide", endSession);
  }

  /** Asks for this wallet's passkey and works its keys out again. */
  async function reopen(signal?: AbortSignal): Promise<DerivedKeys> {
    const { prf } = await askPasskey({ ...ceremony, credentialId, signal });
    if (!prf) throw new PasskeyError("no_prf");
    const fresh = await deriveKeys(prf);
    if (addressOf(fresh.seed) !== address) {
      // Never seen; but signing with another account's key would be worse than stopping.
      wipe(fresh.seed);
      throw new PasskeyError("not_found");
    }
    sealKey = fresh.sealKey;
    return fresh;
  }

  if (sessionMs > 0) startSession(keys.seed, sessionMs);
  else wipe(keys.seed);

  return {
    address,
    async sign(digest, signal) {
      if (held) return signDigest(digest, held.seed);
      const { seed } = await reopen(signal);
      try {
        return signDigest(digest, seed);
      } finally {
        wipe(seed);
      }
    },
    async sealKey() {
      if (sealKey) return sealKey;
      const fresh = await reopen();
      wipe(fresh.seed);
      return fresh.sealKey;
    },
    async session(ms, signal) {
      checkSession(ms);
      if (ms === 0) return endSession();
      const seed = held ? new Uint8Array(held.seed) : (await reopen(signal)).seed;
      startSession(seed, ms);
    },
    forget() {
      endSession();
      sealKey = null;
    },
  };
}
