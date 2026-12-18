/**
 * From a phone number to the identifier it is stored under, without telling anybody which
 * number it is: only a blinded point leaves this device, and the answer is checked against the
 * deployment's public key.
 */
import {
  BadPointError,
  TEST_LOOKUP_KEY,
  VerificationError,
  blind,
  bytesToHex,
  deriveIdentifier,
  derivePepper,
  hexToBytes,
  identifierForNumber,
  unblindAndVerify,
  type LookupPublicKey,
} from "@mergenpay/core";
import { getFetch, isObject, joinUrl, requestJson, retryAfterOf } from "./http";

export type Identified =
  | { status: "ok"; identifier: string }
  | { status: "rate_limited"; retryAfter: number }
  | { status: "unavailable" };

const UNAVAILABLE: Identified = { status: "unavailable" };

/** Asks the blind lookup service. Never throws for a network error or a wrong answer. */
export async function blindIdentifier(
  e164: string,
  opts: { pepperUrl: string; lookupKey?: LookupPublicKey; fetch?: typeof fetch },
): Promise<Identified> {
  const { keyVersion, publicKey } = opts.lookupKey ?? TEST_LOOKUP_KEY;
  const { blinded, r } = blind(e164);
  const res = await requestJson(getFetch(opts.fetch), joinUrl(opts.pepperUrl, "/v1/evaluate"), {
    method: "POST",
    body: { keyVersion, blinded: bytesToHex(blinded) },
  });
  if (!res) return UNAVAILABLE;
  if (res.status === 429) return { status: "rate_limited", retryAfter: retryAfterOf(res) };
  if (res.status !== 200 || !isObject(res.body) || typeof res.body.evaluated !== "string") {
    return UNAVAILABLE;
  }
  try {
    const S = unblindAndVerify(hexToBytes(res.body.evaluated), r, blinded, publicKey);
    return {
      status: "ok",
      identifier: deriveIdentifier(derivePepper(S, keyVersion), keyVersion),
    };
  } catch (e) {
    // A malformed or wrong answer: never use it.
    if (e instanceof BadPointError || e instanceof VerificationError || e instanceof TypeError) {
      return UNAVAILABLE;
    }
    throw e;
  }
}

/**
 * The identifier by the caller's own means: from the published test key when that is the
 * deployment's key, and from the blind lookup service otherwise. Used to check that a voucher
 * is for the number it names. Null when there is no way to find out.
 */
export async function ownIdentifier(
  e164: string,
  opts: { pepperUrl?: string; lookupKey?: LookupPublicKey; fetch?: typeof fetch },
): Promise<Identified | null> {
  const version = opts.lookupKey?.keyVersion ?? TEST_LOOKUP_KEY.keyVersion;
  if (version === TEST_LOOKUP_KEY.keyVersion) {
    const { secretKey, keyVersion } = TEST_LOOKUP_KEY;
    return {
      status: "ok",
      identifier: identifierForNumber(e164, secretKey, keyVersion, "bls-test-key"),
    };
  }
  return opts.pepperUrl ? blindIdentifier(e164, { ...opts, pepperUrl: opts.pepperUrl }) : null;
}
