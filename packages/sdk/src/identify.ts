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
  deriveNumberIdentifier,
  derivePepper,
  evaluateDirect,
  hexToBytes,
  unblindAndVerify,
  type IdentifierVersion,
  type LookupPublicKey,
} from "@mergenpay/core";
import { getFetch, isObject, joinUrl, requestJson, retryAfterOf } from "./http";

type NoAnswer = { status: "rate_limited"; retryAfter: number } | { status: "unavailable" };

export type Identified = { status: "ok"; identifier: string } | NoAnswer;

/**
 * The secret behind a number's identifiers. Everybody who knows the number can get it, a few
 * numbers at a time. It never leaves this device.
 */
export type Peppered = { status: "ok"; pepper: Uint8Array; keyVersion: number } | NoAnswer;

const UNAVAILABLE = { status: "unavailable" } as const;

/** Where the blind lookup service is, and the key its answers are checked against. */
type Lookup = { pepperUrl: string; lookupKey?: LookupPublicKey; fetch?: typeof fetch };

/** Asks the blind lookup service. Never throws for a network error or a wrong answer. */
async function blindPepper(e164: string, opts: Lookup): Promise<Peppered> {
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
    return { status: "ok", pepper: derivePepper(S, keyVersion), keyVersion };
  } catch (e) {
    // A malformed or wrong answer: never use it.
    if (e instanceof BadPointError || e instanceof VerificationError || e instanceof TypeError) {
      return UNAVAILABLE;
    }
    throw e;
  }
}

/** The identifier that belongs to a number and its pepper. */
export function identifierOf(
  e164: string,
  { pepper, keyVersion }: { pepper: Uint8Array; keyVersion: number },
  version: IdentifierVersion,
): string {
  return version === 2
    ? deriveNumberIdentifier(e164, pepper, keyVersion)
    : deriveIdentifier(pepper, keyVersion);
}

const identified = (e164: string, found: Peppered, version: IdentifierVersion): Identified =>
  found.status === "ok" ? { status: "ok", identifier: identifierOf(e164, found, version) } : found;

/** The identifier of a number, by the blind lookup service. `version` is 1 when left out. */
export async function blindIdentifier(
  e164: string,
  opts: Lookup & { version?: IdentifierVersion },
): Promise<Identified> {
  return identified(e164, await blindPepper(e164, opts), opts.version ?? 1);
}

/**
 * The pepper by the caller's own means: from the published test key when that is the
 * deployment's key, and from the blind lookup service otherwise. Null when there is no way to
 * find out.
 */
export async function ownPepper(e164: string, opts: Partial<Lookup>): Promise<Peppered | null> {
  const keyVersion = opts.lookupKey?.keyVersion ?? TEST_LOOKUP_KEY.keyVersion;
  if (keyVersion === TEST_LOOKUP_KEY.keyVersion) {
    const S = evaluateDirect(e164, TEST_LOOKUP_KEY.secretKey);
    return { status: "ok", pepper: derivePepper(S, keyVersion), keyVersion };
  }
  return opts.pepperUrl ? blindPepper(e164, { ...opts, pepperUrl: opts.pepperUrl }) : null;
}

/** The identifier by the caller's own means. Used to check that a voucher is for its number. */
export async function ownIdentifier(
  e164: string,
  opts: Partial<Lookup> & { version?: IdentifierVersion },
): Promise<Identified | null> {
  const found = await ownPepper(e164, opts);
  return found && identified(e164, found, opts.version ?? 1);
}
