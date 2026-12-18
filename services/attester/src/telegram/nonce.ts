import { bytesToHex, hexToBytes } from "@mergenpay/core";
import { derivedKey, hmacKey } from "../derived-key";

/**
 * The random-looking word that ties one Telegram login to one wallet and one moment.
 *
 * The service makes it before the login and Telegram puts it in the signed answer. It is an
 * HMAC over the wallet's address and an end time, with that end time in front, so the service
 * can check it later without having stored anything: an answer that was made for another
 * wallet, or long ago, does not fit.
 */

/** How long somebody has for the whole login, in seconds. */
export const NONCE_SECONDS = 600;
const PURPOSE = "mergen/telegram-nonce/v1";
const FORMAT = /^([0-9a-f]{8})([0-9a-f]{64})$/;

const signedText = (owner: string, until: number) =>
  new TextEncoder().encode(`${PURPOSE}\n${owner}\n${until}`);

export async function makeNonce(
  attesterSecret: string,
  owner: string,
  now: number,
): Promise<{ nonce: string; expiresAt: number }> {
  const until = now + NONCE_SECONDS;
  const key = await hmacKey(await derivedKey(attesterSecret, PURPOSE), "sign");
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, signedText(owner, until)));
  return { nonce: until.toString(16).padStart(8, "0") + bytesToHex(mac), expiresAt: until };
}

export async function checkNonce(
  attesterSecret: string,
  owner: string,
  nonce: string,
  now: number,
): Promise<"ok" | "nonce_invalid" | "nonce_expired"> {
  const [, until, mac] = FORMAT.exec(nonce) ?? [];
  if (!until || !mac) return "nonce_invalid";
  const key = await hmacKey(await derivedKey(attesterSecret, PURPOSE), "verify");
  const end = Number.parseInt(until, 16);
  // Compared by the platform, in constant time.
  const given = new Uint8Array(hexToBytes(mac));
  if (!(await crypto.subtle.verify("HMAC", key, given, signedText(owner, end)))) {
    return "nonce_invalid";
  }
  return now < end ? "ok" : "nonce_expired";
}
