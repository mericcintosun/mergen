// Identifier derivation.
//
// pepper        = HKDF-SHA-256(ikm = S (compressed, 48 bytes), salt = empty,
//                              info = "mergen/v1/pepper" ‖ u32be(keyVersion), 32 bytes)
// identifier v1 = SHA-256("mergen/v1/id" ‖ u32be(keyVersion) ‖ pepper), as 64 hex characters
// identifier v2 = SHA-256("mergen/v2/id" ‖ u32be(keyVersion) ‖ pepper ‖ u56be(digits)), the
//                 same way. `digits` is the number without its plus, read as a whole number.
//
// v1 is for whoever vouches with a key of their own: they say which number it belongs to. In v2
// the number itself is inside, so a proof can show which number an identifier belongs to, and
// nobody has to say it (circuits/telegram-number).
//
// In this prototype S comes from the published test key (see test-key.ts), so an
// identifier hides nothing: anyone can recompute it from a number.

import { hkdf } from "@noble/hashes/hkdf.js";
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { evaluateDirect, G1_BYTES } from "./blind";
import { bytesToHex, concatBytes, hexToBytes, u32be, utf8ToBytes } from "./encoding";
import type { IdentifierMode } from "./messages";
import { E164_PATTERN } from "./phone";
import { HMAC_DEV_KEY_HEX } from "./test-key";

const PEPPER_INFO = "mergen/v1/pepper";
const ID_PREFIX = "mergen/v1/id";
const NUMBER_ID_PREFIX = "mergen/v2/id";
const HMAC_DEV_PREFIX = "mergen/v1/hmac-dev";

/** pepper = HKDF-SHA-256(S, empty salt, "mergen/v1/pepper" ‖ u32be(keyVersion)), 32 bytes. */
export function derivePepper(S: Uint8Array, keyVersion: number): Uint8Array<ArrayBuffer> {
  if (S.length !== G1_BYTES) throw new TypeError("S must be a compressed G1 point");
  const info = concatBytes(utf8ToBytes(PEPPER_INFO), u32be(keyVersion));
  return hkdf(sha256, S, new Uint8Array(0), info, 32);
}

/** identifier = SHA-256("mergen/v1/id" ‖ u32be(keyVersion) ‖ pepper), 64 lowercase hex characters. */
export function deriveIdentifier(pepper: Uint8Array, keyVersion: number): string {
  if (pepper.length !== 32) throw new TypeError("pepper must be 32 bytes");
  return bytesToHex(sha256(concatBytes(utf8ToBytes(ID_PREFIX), u32be(keyVersion), pepper)));
}

/** Which of the two identifiers of a number is meant. See the top of this file. */
export type IdentifierVersion = 1 | 2;

/** A number of at most 15 digits in 7 bytes, the highest first. It does not begin with a zero. */
function digitBytes(e164: string): Uint8Array<ArrayBuffer> {
  if (!E164_PATTERN.test(e164)) throw new TypeError("Input is not an E.164 number");
  return hexToBytes(BigInt(e164.slice(1)).toString(16).padStart(14, "0"));
}

/** identifier v2 = SHA-256("mergen/v2/id" ‖ u32be(keyVersion) ‖ pepper ‖ u56be(digits)). */
export function deriveNumberIdentifier(
  e164: string,
  pepper: Uint8Array,
  keyVersion: number,
): string {
  if (pepper.length !== 32) throw new TypeError("pepper must be 32 bytes");
  const text = [utf8ToBytes(NUMBER_ID_PREFIX), u32be(keyVersion), pepper, digitBytes(e164)];
  return bytesToHex(sha256(concatBytes(...text)));
}

/**
 * HMAC fallback ("hmac-dev"), used only if IDENTIFIER_MODE=hmac-dev.
 * pepper = HMAC-SHA-256(HMAC_DEV_KEY, "mergen/v1/hmac-dev" ‖ u32be(keyVersion) ‖ "tel:" + e164).
 * This is a labelled development stand-in, not the identifier spec.
 */
export function hmacDevPepper(e164: string, keyVersion: number): Uint8Array<ArrayBuffer> {
  const msg = concatBytes(
    utf8ToBytes(HMAC_DEV_PREFIX),
    u32be(keyVersion),
    utf8ToBytes(`tel:${e164}`),
  );
  return hmac(sha256, hexToBytes(HMAC_DEV_KEY_HEX), msg);
}

/**
 * Server-side identifier for a number the caller already sees (S = sk·H, no blinding).
 * Gives the same identifier as the blind path for the same key.
 */
export function identifierForNumber(
  e164: string,
  sk: bigint,
  keyVersion: number,
  mode: IdentifierMode = "bls-test-key",
  version: IdentifierVersion = 1,
): string {
  if (!E164_PATTERN.test(e164)) throw new TypeError("Input is not an E.164 number");
  const pepper =
    mode === "hmac-dev"
      ? hmacDevPepper(e164, keyVersion)
      : derivePepper(evaluateDirect(e164, sk), keyVersion);
  return version === 2
    ? deriveNumberIdentifier(e164, pepper, keyVersion)
    : deriveIdentifier(pepper, keyVersion);
}
