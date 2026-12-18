import { bytesToHex, tryToE164 } from "@mergenpay/core";
import type { PublicKey, TelegramKeys } from "./keys";

/**
 * Reads the phone number out of the signed answer of "Log in with Telegram" (an OpenID
 * Connect id_token), after checking everything that could make it somebody else's answer.
 *
 * Facts: https://core.telegram.org/bots/telegram-login, read on 2026-12-17.
 */
export const TELEGRAM_ISSUER = "https://oauth.telegram.org";

/** Why an answer is not accepted. Each is a different thing to say to the person. */
export type TokenError =
  /** Not an answer of this kind at all. */
  | "token_malformed"
  /** Signed in a way this service does not use, or with a key that Telegram does not list. */
  | "token_algorithm"
  | "token_unknown_key"
  /** Changed after it was signed, or signed by somebody else. */
  | "token_signature"
  | "token_issuer"
  /** Made for another site's bot. */
  | "token_audience"
  | "token_expired"
  | "token_not_fresh"
  /** Made for another wallet, or for another try. */
  | "token_nonce"
  /** The person did not share their number. */
  | "phone_missing"
  | "phone_not_verified"
  /** Telegram also has anonymous numbers (+888), which are not phone numbers. */
  | "phone_unsupported"
  | "unavailable";

export type TokenResult =
  | { ok: true; number: string; expiresAt: number; signature: string }
  | { ok: false; error: TokenError };

export type Expected = {
  issuer: string;
  /** The bot's Client ID. */
  clientId: string;
  nonce: string;
  /** Unix seconds. */
  now: number;
};

const MAX_LENGTH = 8192;
const CLOCK_SKEW_S = 60;
/** An answer is used right after the login. An older one was kept by somebody. */
const MAX_AGE_S = 600;
/** Shorter RSA keys are not worth trusting. Telegram's has 2048 bits. */
const MIN_MODULUS_BYTES = 256;

const RS256 = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" } as const;

const fail = (error: TokenError): TokenResult => ({ ok: false, error });

function bytesOf(base64url: string): Uint8Array<ArrayBuffer> {
  const text = atob(base64url.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(text, (char) => char.charCodeAt(0));
}

function jsonOf(base64url: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(bytesOf(base64url)));
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function signedBy(jwk: PublicKey, text: string, signature: string): Promise<boolean> {
  try {
    if (!jwk.n || !jwk.e || bytesOf(jwk.n).length < MIN_MODULUS_BYTES) return false;
    const publicKey = { kty: "RSA", n: jwk.n, e: jwk.e, alg: "RS256", ext: true };
    const key = await crypto.subtle.importKey("jwk", publicKey, RS256, false, ["verify"]);
    const bytes = new TextEncoder().encode(text);
    return await crypto.subtle.verify(RS256.name, key, bytesOf(signature), bytes);
  } catch {
    return false;
  }
}

export async function phoneFromToken(
  token: string,
  keys: TelegramKeys,
  expected: Expected,
): Promise<TokenResult> {
  const parts = token.length <= MAX_LENGTH ? token.split(".") : [];
  const [head = "", body = "", signature = ""] = parts;
  const header = jsonOf(head);
  const claims = jsonOf(body);
  if (parts.length !== 3 || !header || !claims) return fail("token_malformed");

  // Telegram's default. The token names its own algorithm, and that is never taken as advice.
  if (header.alg !== "RS256" || typeof header.kid !== "string") return fail("token_algorithm");
  const key = await keys.find(header.kid);
  if (key === "unavailable") return fail("unavailable");
  if (!key || key.kty !== "RSA") return fail("token_unknown_key");
  if (!(await signedBy(key, `${head}.${body}`, signature))) return fail("token_signature");

  const { issuer, clientId, nonce, now } = expected;
  if (claims.iss !== issuer) return fail("token_issuer");
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!audience.some((id) => String(id) === clientId)) return fail("token_audience");
  const expiresAt = Number(claims.exp);
  const issuedAt = Number(claims.iat);
  if (!(expiresAt > now - CLOCK_SKEW_S)) return fail("token_expired");
  if (!(issuedAt <= now + CLOCK_SKEW_S) || now - issuedAt > MAX_AGE_S) {
    return fail("token_not_fresh");
  }
  if (claims.nonce !== nonce) return fail("token_nonce");

  const digits = typeof claims.phone_number === "string" ? claims.phone_number : "";
  if (!digits) return fail("phone_missing");
  // Telegram describes this claim as the "user's verified phone number". Its example also has
  // a separate flag, which its list of claims does not name: so a flag that says no is
  // respected, and a flag that is not there is no reason to turn somebody away.
  const { phone_number_verified: verified } = claims;
  if (verified !== undefined && verified !== true) return fail("phone_not_verified");

  const number = `+${digits.replace(/^\+/, "")}`;
  if (tryToE164(number) !== number) return fail("phone_unsupported");
  // The signature by its bytes: the same bytes can be written in more than one way, and an
  // answer is remembered by this.
  return { ok: true, number, expiresAt, signature: bytesToHex(bytesOf(signature)) };
}
