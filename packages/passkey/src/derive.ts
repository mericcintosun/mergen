/**
 * From the secret of a passkey to the keys of a wallet.
 *
 * THE STRINGS BELOW ARE FROZEN. The wallet is not stored anywhere: it is worked out
 * again, from these strings, every time the passkey answers. Change one character and every
 * person opens an empty account and loses the old one for good. derive.test.ts pins the
 * result. A new scheme needs new strings ("…/v2"), a way to open both, and a way to move.
 */
import { ed25519 } from "@noble/curves/ed25519.js";
import { StrKey } from "@stellar/stellar-sdk";
import { utf8, wipe, type Bytes } from "./bytes";

/** What the passkey is asked about. It answers with 32 secret bytes that only it can make. */
export const PRF_INPUT = "mergen/passkey/v1";
/** Purpose one: the seed of the Stellar account's ed25519 key. */
export const SEED_INFO = "mergen/passkey/v1/stellar-ed25519";
/** Purpose two: the key that seals what an app keeps on the device. */
export const SEAL_INFO = "mergen/passkey/v1/local-data";
/** The same for a smart wallet, whose passkey gives no secret. See sealKeyOfHandle. */
export const HANDLE_SEAL_INFO = "mergen/passkey/v1/smart/local-data";

export interface DerivedKeys {
  /** The 32-byte seed of the account. Whoever holds it owns the account: wipe it after use. */
  seed: Bytes;
  /** Seals and opens local data. The browser keeps it: its bytes cannot be read out. */
  sealKey: CryptoKey;
}

/**
 * HKDF-SHA-256 over the passkey's answer, once for each purpose, so that neither key says
 * anything about the other. The answer itself is never used as a key. Its bytes are wiped here.
 */
export async function deriveKeys(prf: Bytes): Promise<DerivedKeys> {
  try {
    const secret = await crypto.subtle.importKey("raw", prf, "HKDF", false, [
      "deriveBits",
      "deriveKey",
    ]);
    const purpose = (info: string) => ({
      name: "HKDF",
      hash: "SHA-256",
      // The passkey's answer is already uniform, so no salt is needed; this is "no salt".
      salt: new Uint8Array(32),
      info: utf8(info),
    });
    const [seed, sealKey] = await Promise.all([
      crypto.subtle.deriveBits(purpose(SEED_INFO), secret, 256),
      crypto.subtle.deriveKey(purpose(SEAL_INFO), secret, { name: "AES-GCM", length: 256 }, false, [
        "encrypt",
        "decrypt",
      ]),
    ]);
    return { seed: new Uint8Array(seed), sealKey };
  } finally {
    wipe(prf);
  }
}

/**
 * The key for local data of a smart wallet. Its passkey gives no secret, but it does keep the
 * random bytes it was made with, and hands them to this site only, after it has recognised the
 * person. So a copy of the browser's files does not open a sealed text. The passkey's keeper
 * could: to the standard these bytes are a name, not a secret. Good enough for a note on the
 * person's own device, and never used for money.
 */
export async function sealKeyOfHandle(handle: Bytes): Promise<CryptoKey> {
  const secret = await crypto.subtle.importKey("raw", handle, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: utf8(HANDLE_SEAL_INFO) },
    secret,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/** The Stellar address (G...) that belongs to a seed. */
export function addressOf(seed: Uint8Array): string {
  return StrKey.encodeEd25519PublicKey(ed25519.getPublicKey(seed));
}

/** The account's signature over 32 bytes that were hashed from what is being approved. */
export function signDigest(digest: Uint8Array, seed: Uint8Array): Uint8Array {
  return ed25519.sign(digest, seed);
}
