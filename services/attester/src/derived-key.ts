import { StrKey } from "@stellar/stellar-sdk";

/**
 * Keys for small jobs, made from the attester's key so that a host has no more secrets to
 * keep. Each purpose gives an unrelated key, and none of them leads back to the attester's:
 * losing one costs that job only.
 */
export async function derivedKey(
  attesterSecret: string,
  purpose: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const seed = StrKey.decodeEd25519SecretSeed(attesterSecret);
  const key = await hmacKey(new Uint8Array(seed), "sign");
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(purpose)));
}

export function hmacKey(
  bytes: Uint8Array<ArrayBuffer>,
  use: "sign" | "verify",
): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", bytes, { name: "HMAC", hash: "SHA-256" }, false, [use]);
}
