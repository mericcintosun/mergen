// Blind BLS evaluation on BLS12-381 (identifier spec v1).
//
// Client:  H = hash_to_G1("tel:" + e164), random r, B = r·H  -> sends only B
// Service: checks B, Z = k·B                                 -> returns Z
// Client:  checks Z, requires e(Z, g2) = e(B, PK), S = r⁻¹·Z
//
// The service sees a random-looking point, not the number. This is a blind
// signature, not zero-knowledge, and the service still sees IP address and timing.

import { bls12_381 as bls } from "@noble/curves/bls12-381.js";
import { randomBytes } from "@noble/hashes/utils.js";
import { bytesToHex, utf8ToBytes } from "./encoding";
import { E164_PATTERN } from "./phone";

/** Hash-to-curve suite and frozen domain separation tag. */
export const SUITE = "BLS12381G1_XMD:SHA-256_SSWU_RO_";
export const DST = `MERGEN-V01-CS01-with-${SUITE}`;

/** Compressed sizes on the wire. */
export const G1_BYTES = 48;
export const G2_BYTES = 96;

const G1 = bls.G1.Point;
const G2 = bls.G2.Point;
const Fr = bls.fields.Fr;
const Fp12 = bls.fields.Fp12;
const ORDER = Fr.ORDER;

export type G1Point = InstanceType<typeof G1>;
export type G2Point = InstanceType<typeof G2>;

/** A point failed a check: wrong length, not on the curve, not in the subgroup, or the identity. */
export class BadPointError extends Error {
  override readonly name = "BadPointError";
  constructor(reason: string) {
    super(`bad_point: ${reason}`);
  }
}

/** The evaluation did not match the public key: the answer is wrong and must not be used. */
export class VerificationError extends Error {
  override readonly name = "VerificationError";
  constructor() {
    super("Blind evaluation does not match the public key");
  }
}

function assertE164(e164: string): void {
  // Do not echo the input: it is a phone number.
  if (!E164_PATTERN.test(e164)) throw new TypeError("Input is not an E.164 number");
}

function assertScalar(k: bigint): void {
  if (k <= 0n || k >= ORDER) throw new RangeError("Scalar out of range");
}

/** Decode a compressed G1 point and reject off-curve, non-subgroup and identity points. */
export function decodeG1(bytes: Uint8Array): G1Point {
  if (bytes.length !== G1_BYTES) throw new BadPointError("length");
  let p: G1Point;
  try {
    p = G1.fromBytes(bytes);
    p.assertValidity(); // on curve and in the prime-order subgroup
  } catch {
    throw new BadPointError("not a valid G1 point");
  }
  if (p.is0()) throw new BadPointError("identity");
  return p;
}

/** Decode a compressed G2 point and reject off-curve, non-subgroup and identity points. */
export function decodeG2(bytes: Uint8Array): G2Point {
  if (bytes.length !== G2_BYTES) throw new BadPointError("length");
  let p: G2Point;
  try {
    p = G2.fromBytes(bytes);
    p.assertValidity();
  } catch {
    throw new BadPointError("not a valid G2 point");
  }
  if (p.is0()) throw new BadPointError("identity");
  return p;
}

/** H = hash_to_G1("tel:" + e164) with the frozen DST. */
export function hashToPoint(e164: string): G1Point {
  assertE164(e164);
  return bls.G1.hashToCurve(utf8ToBytes(`tel:${e164}`), { DST }) as G1Point;
}

/** Uniform scalar in [1, n-1], from 64 random bytes (bias below 2^-256). */
export function randomScalar(): bigint {
  const n = BigInt(`0x${bytesToHex(randomBytes(64))}`);
  return (n % (ORDER - 1n)) + 1n;
}

/** Client step: B = r·H. Returns the compressed B to send and r to keep in memory. */
export function blind(e164: string): { blinded: Uint8Array<ArrayBuffer>; r: bigint } {
  const H = hashToPoint(e164);
  const r = randomScalar();
  return { blinded: H.multiply(r).toBytes(true), r };
}

/** Service step: checks B, returns Z = sk·B compressed. Throws BadPointError for a bad B. */
export function evaluate(blinded: Uint8Array, sk: bigint): Uint8Array<ArrayBuffer> {
  assertScalar(sk);
  const B = decodeG1(blinded);
  return B.multiply(sk).toBytes(true);
}

/**
 * Client step: checks Z, requires e(Z, g2) = e(B, PK), then S = r⁻¹·Z.
 * Returns S compressed (48 bytes). Throws BadPointError or VerificationError;
 * there is no option to skip the check.
 */
export function unblindAndVerify(
  evaluated: Uint8Array,
  r: bigint,
  blinded: Uint8Array,
  pk: Uint8Array,
): Uint8Array<ArrayBuffer> {
  assertScalar(r);
  const Z = decodeG1(evaluated);
  const B = decodeG1(blinded);
  const PK = decodeG2(pk);
  // e(Z, -g2) · e(B, PK) = 1  <=>  e(Z, g2) = e(B, PK)
  const gt = bls.pairingBatch([
    { g1: Z, g2: G2.BASE.negate() },
    { g1: B, g2: PK },
  ]);
  if (!Fp12.eql(gt, Fp12.ONE)) throw new VerificationError();
  return Z.multiply(Fr.inv(r)).toBytes(true);
}

/** S = sk·H computed directly. Used by a service that already sees the number. */
export function evaluateDirect(e164: string, sk: bigint): Uint8Array<ArrayBuffer> {
  assertScalar(sk);
  return hashToPoint(e164).multiply(sk).toBytes(true);
}

/** PK = sk·G2, compressed (96 bytes). */
export function publicKeyFor(sk: bigint): Uint8Array<ArrayBuffer> {
  assertScalar(sk);
  return G2.BASE.multiply(sk).toBytes(true);
}
