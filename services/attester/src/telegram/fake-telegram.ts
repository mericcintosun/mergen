import { bytesToBase64 } from "@mergenpay/core";

/**
 * For tests only: an issuer that takes Telegram's place. It has a key of its own, so no bot
 * and no network are needed, and every answer it signs can be made wrong in one way.
 */

export const FAKE_ISSUER = "https://telegram.test";
export const FAKE_KEYS_URL = "https://telegram.test/keys";
export const CLIENT_ID = "8123456789";

const base64url = (bytes: Uint8Array) =>
  bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const encode = (value: unknown) => base64url(new TextEncoder().encode(JSON.stringify(value)));

export type Claims = Record<string, unknown>;

export async function fakeTelegram(kid = "oidc-1", modulusLength = 2048) {
  const { privateKey, publicKey } = (await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const { n, e } = (await crypto.subtle.exportKey("jwk", publicKey)) as JsonWebKey;

  return {
    /** What the issuer publishes. */
    jwks: { keys: [{ kty: "RSA", alg: "RS256", kid, n, e }] },

    /** A signed answer as Telegram gives it, with any claim replaced. */
    async token(claims: Claims, header: Claims = {}): Promise<string> {
      const now = Math.floor(Date.now() / 1000);
      const text = `${encode({ alg: "RS256", kid, typ: "JWT", ...header })}.${encode({
        iss: FAKE_ISSUER,
        aud: CLIENT_ID,
        sub: "1234567890",
        iat: now - 5,
        exp: now + 3595,
        ...claims,
      })}`;
      const signature = await crypto.subtle.sign(
        "RSASSA-PKCS1-v1_5",
        privateKey,
        new TextEncoder().encode(text),
      );
      return `${text}.${base64url(new Uint8Array(signature))}`;
    },
  };
}

/** The same answer with other claims and the old signature. */
export function tamper(token: string, claims: Claims): string {
  const [head, , signature] = token.split(".");
  return `${head}.${encode(claims)}.${signature}`;
}
