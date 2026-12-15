// Keys for the blind evaluation. A deployment that keeps real numbers uses a key of its own,
// made once and offline, kept secret by its lookup service, with a version above 0. Version 0
// is the published test key (test-key.ts), which hides nothing.

import { bls12_381 as bls } from "@noble/curves/bls12-381.js";
import { decodeG2, publicKeyFor, randomScalar } from "./blind";
import { bytesToHex, hexToBytes } from "./encoding";
import { TEST_KEY } from "./test-key";

/** The part of a lookup key that clients see: they check every answer against it. */
export type LookupPublicKey = Readonly<{
  keyVersion: number;
  /** k·G2, compressed (96 bytes). */
  publicKey: Uint8Array;
}>;

/** A whole lookup key. Only the lookup service holds `secretKey`. */
export type LookupKey = LookupPublicKey &
  Readonly<{
    secretKey: bigint;
    /** True for the published test key, which anyone can use. */
    testKey: boolean;
  }>;

/** The published test key, in the same shape as a real one. */
export const TEST_LOOKUP_KEY: LookupKey = Object.freeze({
  keyVersion: TEST_KEY.keyVersion,
  secretKey: TEST_KEY.secretKey,
  publicKey: TEST_KEY.publicKey,
  testKey: true,
});

const SECRET_HEX = /^[0-9a-f]{64}$/;

/** A new secret for a lookup key, as 64 hex characters. Make it once, offline, and keep it. */
export function newLookupSecret(): string {
  return randomScalar().toString(16).padStart(64, "0");
}

/**
 * The key for a secret written as 64 hex characters, with its version. Throws for anything
 * else, and for version 0, which belongs to the published test key.
 */
export function lookupKeyFromHex(secretHex: string, keyVersion: number): LookupKey {
  const hex = secretHex.trim().toLowerCase();
  if (!SECRET_HEX.test(hex)) throw new TypeError("A lookup secret is 64 hex characters");
  if (!Number.isSafeInteger(keyVersion) || keyVersion < 1 || keyVersion > 0xffff_ffff) {
    throw new RangeError("A lookup key version is a whole number from 1");
  }
  const secretKey = BigInt(`0x${hex}`);
  return Object.freeze({
    keyVersion,
    secretKey,
    publicKey: publicKeyFor(secretKey),
    testKey: false,
  });
}

/** The public key from its hex form, checked. Throws BadPointError for a point that is not one. */
export function lookupPublicKeyFromHex(publicKeyHex: string, keyVersion: number): LookupPublicKey {
  const publicKey = hexToBytes(publicKeyHex.trim().toLowerCase());
  decodeG2(publicKey);
  return Object.freeze({ keyVersion, publicKey });
}

/** The public key as the directory contract stores it: uncompressed, 192 bytes. */
export function uncompressedPublicKey(publicKey: Uint8Array): Uint8Array<ArrayBuffer> {
  decodeG2(publicKey);
  return bls.G2.Point.fromBytes(publicKey).toBytes(false);
}

/** The public key as hex, the form that settings files and answers carry. */
export function publicKeyHex(key: LookupPublicKey): string {
  return bytesToHex(key.publicKey);
}
