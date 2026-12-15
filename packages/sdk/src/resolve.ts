import {
  BadPointError,
  TEST_LOOKUP_KEY,
  VerificationError,
  blind,
  bytesToHex,
  deriveIdentifier,
  derivePepper,
  hexToBytes,
  isIdentifier,
  toE164,
  unblindAndVerify,
  type CountryCode,
  type LookupPublicKey,
  type RecordView,
} from "@mergen/core";
import { StrKey } from "@stellar/stellar-sdk";
import { readDirectory, toRecordView, type DirectoryRead, type DirectoryTarget } from "./directory";
import {
  getFetch,
  isObject,
  joinUrl,
  requestJson,
  retryAfterOf,
  type FetchLike,
  type JsonResponse,
} from "./http";

/**
 * "blind": only a blinded point left the device (the number was not sent).
 * "server": the number was sent in a POST body to the lookup service.
 */
export type LookupPath = "blind" | "server";

export type ResolveResult =
  | { status: "found"; path: LookupPath; e164: string; record: RecordView; destination: string }
  | { status: "none" | "conflict" | "invalid"; path: LookupPath }
  | { status: "expired"; path: LookupPath; expiredAt: string }
  | { status: "rate_limited"; retryAfter: number }
  | { status: "unavailable" };

export type ResolveOptions = {
  /** Base URL of the lookup service. */
  attesterUrl: string;
  /**
   * Base URL of the blind evaluation service. When set (non-empty), the lookup takes the
   * blind path and the number never leaves this device. When unset or "", the server path
   * sends the number to attesterUrl. The blind path never falls back to the server path.
   */
  pepperUrl?: string;
  /**
   * The directory contract on Stellar. When set together with pepperUrl, the record is read
   * straight from the contract: after the blind step, no service is asked who owns a number.
   * Without pepperUrl it has no effect (the server path asks attesterUrl, which reads the
   * same contract when it is configured for it).
   */
  directory?: DirectoryTarget;
  /**
   * The lookup service's public key, which every blind answer is checked against. The
   * published test key when left out; a deployment with a secret key publishes its public part.
   */
  lookupKey?: LookupPublicKey;
  defaultCountry?: CountryCode;
  fetch?: typeof fetch;
};

/**
 * Find the wallet linked to a phone number. Never throws for network or service errors:
 * those come back as { status: "unavailable" }.
 *
 * The blind path verifies the evaluation against the lookup service's public key (the
 * published test key unless `lookupKey` names another) and rejects a wrong answer. With the
 * test key the blind path keeps the number off the wire, but anyone can compute an identifier.
 */
export async function resolvePhone(input: string, opts: ResolveOptions): Promise<ResolveResult> {
  const path: LookupPath = opts.pepperUrl ? "blind" : "server";
  let e164: string;
  try {
    e164 = toE164(input, opts.defaultCountry);
  } catch {
    return { status: "invalid", path };
  }
  const fetchImpl = getFetch(opts.fetch);
  return opts.pepperUrl
    ? resolveBlind(e164, opts.pepperUrl, opts.attesterUrl, fetchImpl, opts)
    : resolveServer(e164, opts.attesterUrl, fetchImpl);
}

async function resolveServer(
  e164: string,
  attesterUrl: string,
  fetchImpl: FetchLike,
): Promise<ResolveResult> {
  const res = await requestJson(fetchImpl, joinUrl(attesterUrl, "/v1/lookup"), {
    method: "POST",
    body: { number: e164 },
  });
  if (res?.status === 400) return { status: "invalid", path: "server" };
  return toResult(res, "server", e164, null);
}

async function resolveBlind(
  e164: string,
  pepperUrl: string,
  attesterUrl: string,
  fetchImpl: FetchLike,
  opts: Pick<ResolveOptions, "directory" | "fetch" | "lookupKey">,
): Promise<ResolveResult> {
  const key = opts.lookupKey ?? TEST_LOOKUP_KEY;
  const { keyVersion } = key;
  const { blinded, r } = blind(e164);
  const evalRes = await requestJson(fetchImpl, joinUrl(pepperUrl, "/v1/evaluate"), {
    method: "POST",
    body: { keyVersion, blinded: bytesToHex(blinded) },
  });
  if (!evalRes) return { status: "unavailable" };
  if (evalRes.status === 429) return { status: "rate_limited", retryAfter: retryAfterOf(evalRes) };
  if (
    evalRes.status !== 200 ||
    !isObject(evalRes.body) ||
    typeof evalRes.body.evaluated !== "string"
  ) {
    return { status: "unavailable" };
  }

  let identifier: string;
  try {
    const S = unblindAndVerify(hexToBytes(evalRes.body.evaluated), r, blinded, key.publicKey);
    identifier = deriveIdentifier(derivePepper(S, keyVersion), keyVersion);
  } catch (e) {
    // A malformed or wrong answer: never use it.
    if (e instanceof BadPointError || e instanceof VerificationError || e instanceof TypeError) {
      return { status: "unavailable" };
    }
    throw e;
  }

  if (opts.directory) {
    const read = await readDirectory(identifier, { ...opts.directory, fetch: opts.fetch });
    return fromDirectory(read, e164, identifier);
  }

  const res = await requestJson(fetchImpl, joinUrl(attesterUrl, `/v1/records/${identifier}`), {
    method: "GET",
  });
  return toResult(res, "blind", e164, identifier);
}

function fromDirectory(read: DirectoryRead, e164: string, identifier: string): ResolveResult {
  switch (read.status) {
    case "found": {
      const record = toRecordView(identifier, read.record);
      return { status: "found", path: "blind", e164, record, destination: record.owner };
    }
    case "none":
      return { status: "none", path: "blind" };
    case "conflict":
      return { status: "conflict", path: "blind" };
    case "expired":
      return {
        status: "expired",
        path: "blind",
        expiredAt: new Date(read.expiredAt * 1000).toISOString(),
      };
    default:
      return { status: "unavailable" };
  }
}

function toResult(
  res: JsonResponse | null,
  path: LookupPath,
  e164: string,
  expectedIdentifier: string | null,
): ResolveResult {
  if (!res) return { status: "unavailable" };
  if (res.status === 429) return { status: "rate_limited", retryAfter: retryAfterOf(res) };
  if (res.status !== 200 || !isObject(res.body)) return { status: "unavailable" };
  const body = res.body;
  switch (body.status) {
    case "found": {
      const record = parseRecord(body.record);
      if (!record) return { status: "unavailable" };
      // On the blind path, the record must be the one we asked for.
      if (expectedIdentifier !== null && record.identifier !== expectedIdentifier) {
        return { status: "unavailable" };
      }
      return { status: "found", path, e164, record, destination: record.owner };
    }
    case "none":
      return { status: "none", path };
    case "conflict":
      return { status: "conflict", path };
    case "expired":
      return typeof body.expiredAt === "string"
        ? { status: "expired", path, expiredAt: body.expiredAt }
        : { status: "unavailable" };
    case "rate_limited":
      return { status: "rate_limited", retryAfter: retryAfterOf(res) };
    default:
      return { status: "unavailable" };
  }
}

function parseRecord(value: unknown): RecordView | null {
  if (!isObject(value)) return null;
  const { identifier, owner, claimedAt, ownerSince, expiresAt, identifierMode, store } = value;
  if (typeof identifier !== "string" || !isIdentifier(identifier)) return null;
  if (typeof owner !== "string" || !StrKey.isValidEd25519PublicKey(owner)) return null;
  if (
    typeof claimedAt !== "string" ||
    typeof ownerSince !== "string" ||
    typeof expiresAt !== "string"
  ) {
    return null;
  }
  if (
    identifierMode !== "bls-test-key" &&
    identifierMode !== "bls" &&
    identifierMode !== "hmac-dev"
  )
    return null;
  return {
    identifier,
    owner,
    source: "demo",
    claimedAt,
    ownerSince,
    expiresAt,
    store: store === "stellar" ? "stellar" : "stand-in",
    identifierMode,
  };
}

/** SEP-0002 address for a number, for example "+447700900214*sandbox.localhost". */
export function toFederationAddress(e164: string, domain: string): string {
  return `${e164}*${domain}`;
}
