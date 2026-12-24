import {
  isDemoNumber,
  isIdentifier,
  isMark,
  toE164,
  type CountryCode,
  type RecordView,
} from "@mergenpay/core";
import { settlePlaces, vouchingFor, type Places, type SettledPlaces } from "./deployment";
import { isWalletAddress, readDirectory, toRecordView, type DirectoryRead } from "./directory";
import { getFetch, isObject, joinUrl, requestJson, retryAfterOf, type JsonResponse } from "./http";
import { blindPepper, identifierOf } from "./identify";

/**
 * "blind": only a blinded point left the device (the number was not sent).
 * "server": the number was sent in a POST body to the lookup service.
 */
export type LookupPath = "blind" | "server";

export type ResolveResult =
  | {
      status: "found";
      path: LookupPath;
      e164: string;
      record: RecordView;
      /**
       * The wallet to pay: an account (G...), or a contract account (C...) for somebody with a
       * smart wallet. The payments of this package reach both. `isAccountId` tells them apart
       * for code that sends classic payment operations, which reach only the first.
       */
      destination: string;
    }
  | { status: "none" | "conflict" | "invalid"; path: LookupPath }
  | {
      status: "expired";
      path: LookupPath;
      expiredAt: string;
      /**
       * The record as it was while the link lasted, for a caller that asked with `includeEnded`.
       * Only on the blind path, where this device reads the directory itself. Nobody may be paid
       * by it.
       */
      was?: RecordView;
    }
  | { status: "rate_limited"; retryAfter: number }
  | { status: "unavailable" };

/** Where to look (see Places: the public demo when nothing is given) and how to read the input. */
export type ResolveOptions = Pick<
  Places,
  "deployment" | "attesterUrl" | "pepperUrl" | "directory" | "lookupKey"
> & {
  /** The country of a number that is typed without its calling code, for example "GB". */
  defaultCountry?: CountryCode;
  /**
   * Hand out the record of a link that has ended too (`was`), for an app that lets the person
   * who had the number link it again.
   */
  includeEnded?: boolean;
  fetch?: typeof fetch;
};

/**
 * Find the wallet linked to a phone number. Never throws for network or service errors:
 * those come back as { status: "unavailable" }.
 *
 * With a blind lookup service (the public demo has one) the number never leaves this device.
 * The record is then read straight from the directory contract, when there is one: no service
 * is asked who owns a number. Otherwise the number goes to the number service in a POST body,
 * and its answer is taken on trust. That is no way to find a real number that a contract
 * vouches for (`vouchingFor`): such a lookup is "unavailable", and the number is not sent.
 */
export async function resolvePhone(
  input: string,
  opts: ResolveOptions = {},
): Promise<ResolveResult> {
  const places = settlePlaces(opts);
  const path: LookupPath = places.pepperUrl ? "blind" : "server";
  let e164: string;
  try {
    e164 = toE164(input, opts.defaultCountry);
  } catch {
    return { status: "invalid", path };
  }
  return path === "blind"
    ? resolveBlind(e164, places, opts)
    : resolveServer(e164, places, opts.fetch);
}

async function resolveServer(
  e164: string,
  { attesterUrl, directory }: SettledPlaces,
  fetchImpl?: typeof fetch,
): Promise<ResolveResult> {
  // Whose word counts is for this app to say, never for the service that is asked.
  const rule = directory && vouchingFor(e164, directory);
  // A contract vouches for this number, so that nobody has to believe a service. Here the
  // service would say which record is the number's, and this device has no way to check that:
  // the wallet of another number that the contract knows would pass every check of a payment.
  if (rule?.version === 2) return { status: "unavailable" };
  const res = await requestJson(getFetch(fetchImpl), joinUrl(attesterUrl, "/v1/lookup"), {
    method: "POST",
    body: { number: e164 },
  });
  if (res?.status === 400) return { status: "invalid", path: "server" };
  const answer = toResult(res, "server", e164, null);
  if (answer.status !== "found" || !rule) return answer;
  // The pay contract goes by this attester when it checks the service's answer.
  return { ...answer, record: { ...answer.record, attester: rule.attester } };
}

async function resolveBlind(
  e164: string,
  { attesterUrl, pepperUrl = "", lookupKey, directory }: SettledPlaces,
  { fetch: fetchImpl, includeEnded }: ResolveOptions,
): Promise<ResolveResult> {
  const found = await blindPepper(e164, { pepperUrl, lookupKey, fetch: fetchImpl });
  if (found.status !== "ok") return found;

  if (directory) {
    const { attester, version } = vouchingFor(e164, directory);
    const identifier = identifierOf(e164, found, version);
    const place = { ...directory, attester, fetch: fetchImpl };
    const read = await readDirectory(identifier, { ...place, includeEnded });
    return fromDirectory(read, e164, identifier, attester);
  }
  // Without a directory only the service knows who vouches for real numbers, so it is asked for
  // both identifiers that one can have: the one of a proof first, and then the one of a key.
  let answer: ResolveResult = { status: "none", path: "blind" };
  for (const version of isDemoNumber(e164) ? ([1] as const) : ([2, 1] as const)) {
    const identifier = identifierOf(e164, found, version);
    const url = joinUrl(attesterUrl, `/v1/records/${identifier}`);
    const res = await requestJson(getFetch(fetchImpl), url, { method: "GET" });
    answer = toResult(res, "blind", e164, identifier);
    if (answer.status !== "none") break;
  }
  return answer;
}

/** `attester` is the one that was asked for, by the rule. No answer says who vouches. */
function fromDirectory(
  read: DirectoryRead,
  e164: string,
  identifier: string,
  attester: string,
): ResolveResult {
  switch (read.status) {
    case "found": {
      const record = toRecordView(identifier, read.record, attester);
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
        ...(read.was ? { was: toRecordView(identifier, read.was, attester) } : {}),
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
  const { mark, markSince } = value;
  if (typeof identifier !== "string" || !isIdentifier(identifier)) return null;
  if (typeof owner !== "string" || !isWalletAddress(owner)) return null;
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
  if (!isMark(mark) || typeof markSince !== "string") return null;
  return {
    identifier,
    owner,
    source: "demo",
    claimedAt,
    ownerSince,
    expiresAt,
    mark,
    markSince,
    store: store === "stellar" ? "stellar" : "stand-in",
    identifierMode,
  };
}

/**
 * SEP-0002 address for a number, for example "+447700900214*sandbox.localhost". A wallet that
 * pays such an address asks the server of that domain for the wallet behind it, and takes its
 * word: no contract looks the number up again, for a real number either.
 */
export function toFederationAddress(e164: string, domain: string): string {
  return `${e164}*${domain}`;
}
