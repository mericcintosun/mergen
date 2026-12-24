import {
  base64ToBytes,
  bytesToBase64,
  claimMessage,
  isDemoNumber,
  isIdentifier,
  revokeMessage,
  utf8ToBytes,
  type RecordView,
} from "@mergenpay/core";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { settlePlaces, withOwnAttester, type Places, type SettledPlaces } from "./deployment";
import { buildRevokeOperation } from "./directory";
import { asMergenError } from "./errors";
import { errorCodeOf, getFetch, isObject, joinUrl, requestJson, retryAfterOf } from "./http";
import { linkWithVoucher, parseVoucher, type ClaimResult, type OnNumber } from "./link";
import { sendAs } from "./contract-owner";
import { addressOf, isKeypair, type Owner } from "./owner";

export type RevokeResult =
  | {
      ok: true;
      revokedAt: string;
      /** The Stellar transaction that deleted the record. Set only when it was on Stellar. */
      hash?: string;
    }
  | { ok: false; error: "not_found" | "not_owner" | "bad_signature" | "declined" | "unavailable" }
  /** Sent, and not known yet how it ended: the record may be gone already. Look it up. */
  | { ok: false; error: "timeout"; hash: string };

/** ed25519 signature over the UTF-8 message, base64. Signs in memory; nothing is stored. */
export function signMessage(kp: Keypair, message: string): string {
  return bytesToBase64(kp.sign(utf8ToBytes(message)));
}

/** Checks a base64 ed25519 signature by a G address over the UTF-8 message. Never throws. */
export function verifyOwnerSignature(owner: string, message: string, sig: string): boolean {
  try {
    if (!StrKey.isValidEd25519PublicKey(owner)) return false;
    return Keypair.fromPublicKey(owner).verify(utf8ToBytes(message), base64ToBytes(sig));
  } catch {
    return false;
  }
}

const nowSeconds = () => Math.floor(Date.now() / 1000);

/** How many numbers to try when someone else links the offered one first. */
const CLAIM_ATTEMPTS = 3;

/**
 * Link a fictional demo number to the owner. The demo service picks a free one, or gives back
 * the one in `number` when nobody has it.
 *
 * The record is written to the directory contract on Stellar: the service only signs a
 * voucher, and the owner sends the transaction and pays its fee. The owner's account must
 * already exist on testnet with a little XLM. The same approval opens the owner's line for each
 * issued asset of `pay`, so the number can be paid in dollars from the start.
 *
 * With an `attesterUrl` and no `directory`, the local stand-in store of that service keeps the
 * record and nothing is written to Stellar.
 */
export async function claimDemoNumber(
  opts: Places & {
    owner: Owner;
    /** Ask for this demo number and no other. "taken" when somebody has it. */
    number?: string;
    /** Called before the link is sent, so that a screen can show the number meanwhile. */
    onNumber?: OnNumber;
    fetch?: typeof fetch;
  },
): Promise<ClaimResult> {
  const places = settlePlaces(opts);
  const { directory } = places;
  if (!directory) return claimInStandIn(places.attesterUrl, opts.owner, opts.fetch);

  const owner = addressOf(opts.owner);
  for (let attempt = 0; attempt < CLAIM_ATTEMPTS; attempt++) {
    const offer = await askForVoucher(places, { owner, number: opts.number }, opts.fetch);
    if (!offer.ok) return offer;
    // Only a made-up demo number, and only the one that was asked for, if one was.
    if (!isDemoNumber(offer.number) || (opts.number ?? offer.number) !== offer.number) {
      return { ok: false, error: "bad_voucher" };
    }
    const result = await linkWithVoucher({
      ...offer,
      owner: opts.owner,
      directory,
      pay: places.pay,
      identify: places,
      onNumber: opts.onNumber,
      fetch: opts.fetch,
    });
    // Someone linked this number between the offer and our transaction: ask for another.
    if (!result.ok && result.error === "taken" && opts.number === undefined) continue;
    return result;
  }
  return { ok: false, error: "pool_exhausted" };
}

type Offer = { ok: true; number: string; voucher: NonNullable<ReturnType<typeof parseVoucher>> };

async function askForVoucher(
  places: SettledPlaces,
  body: { owner: string; number?: string },
  fetchImpl?: typeof fetch,
): Promise<Offer | Extract<ClaimResult, { ok: false }>> {
  const url = joinUrl(places.attesterUrl, "/v1/demo/voucher");
  const res = await requestJson(getFetch(fetchImpl), url, { method: "POST", body });
  if (!res) return { ok: false, error: "unavailable" };
  if (res.status === 409) {
    return { ok: false, error: errorCodeOf(res) === "taken" ? "taken" : "pool_exhausted" };
  }
  if (res.status === 429) {
    return { ok: false, error: "rate_limited", retryAfter: retryAfterOf(res) };
  }
  if (res.status !== 201 || !isObject(res.body)) return { ok: false, error: "unavailable" };
  const { number } = res.body;
  const voucher = parseVoucher(res.body.voucher);
  return typeof number === "string" && voucher
    ? { ok: true, number, voucher }
    : { ok: false, error: "unavailable" };
}

/** The stand-in store checks a signed message, which only a key in memory can make here. */
async function claimInStandIn(
  attesterUrl: string,
  key: Owner,
  fetchImpl?: typeof fetch,
): Promise<ClaimResult> {
  if (!isKeypair(key)) return { ok: false, error: "unavailable" };
  const owner = key.publicKey();
  const ts = nowSeconds();
  const res = await requestJson(getFetch(fetchImpl), joinUrl(attesterUrl, "/v1/demo/claim"), {
    method: "POST",
    body: { owner, ts, sig: signMessage(key, claimMessage(owner, ts)) },
  });
  if (!res) return { ok: false, error: "unavailable" };
  if ((res.status === 200 || res.status === 201) && isObject(res.body)) {
    const { number, record } = res.body;
    if (typeof number === "string" && isObject(record)) {
      // This store has no attesters. One that its answer names is not handed on: the caller
      // could pass it to a function that writes to Stellar.
      const kept = { ...record };
      delete kept.attester;
      return { ok: true, number, record: kept as RecordView };
    }
    return { ok: false, error: "unavailable" };
  }
  if (res.status === 401) return { ok: false, error: "bad_signature" };
  if (res.status === 409) return { ok: false, error: "pool_exhausted" };
  if (res.status === 429)
    return { ok: false, error: "rate_limited", retryAfter: retryAfterOf(res) };
  return { ok: false, error: "unavailable" };
}

/**
 * Unlink a record owned by the key. After this, lookups stop finding it.
 *
 * The owner deletes the record on Stellar directly: no service takes part, so no service can
 * refuse or delay an unlink. Only a record of the stand-in store goes through its service.
 */
export async function revokeNumber(
  opts: Places & {
    owner: Owner;
    identifier: string;
    /**
     * Who vouches for the number: `attester` of its record. That of the places if left out. One
     * that the places do not name is "unavailable", and nothing is signed.
     */
    attester?: string;
    fetch?: typeof fetch;
  },
): Promise<RevokeResult> {
  if (!isIdentifier(opts.identifier)) return { ok: false, error: "not_found" };
  const { directory, attesterUrl } = settlePlaces(opts);
  if (!directory) return revokeInStandIn(attesterUrl, opts.owner, opts.identifier, opts.fetch);
  const record = withOwnAttester(directory, opts.attester);
  if (!record) return { ok: false, error: "unavailable" };

  try {
    const { identifier } = opts;
    const revoke = buildRevokeOperation({
      ...record,
      identifier,
      owner: addressOf(opts.owner),
    });
    const { hash } = await sendAs({ ...directory, fetch: opts.fetch }, opts.owner, revoke);
    return { ok: true, revokedAt: new Date().toISOString(), hash };
  } catch (err) {
    const { reason, hash } = asMergenError(err);
    if (reason === "not_found" || reason === "declined") return { ok: false, error: reason };
    if (reason === "not_authorized") return { ok: false, error: "not_owner" };
    if (reason === "timeout" && hash) return { ok: false, error: "timeout", hash };
    return { ok: false, error: "unavailable" };
  }
}

async function revokeInStandIn(
  attesterUrl: string,
  key: Owner,
  identifier: string,
  fetchImpl?: typeof fetch,
): Promise<RevokeResult> {
  if (!isKeypair(key)) return { ok: false, error: "unavailable" };
  const owner = key.publicKey();
  const ts = nowSeconds();
  const sig = signMessage(key, revokeMessage(identifier, owner, ts));
  const res = await requestJson(getFetch(fetchImpl), joinUrl(attesterUrl, "/v1/demo/revoke"), {
    method: "POST",
    body: { identifier, owner, ts, sig },
  });
  if (!res) return { ok: false, error: "unavailable" };
  if (res.status === 200 && isObject(res.body) && typeof res.body.revokedAt === "string") {
    return { ok: true, revokedAt: res.body.revokedAt };
  }
  if (res.status === 401) return { ok: false, error: "bad_signature" };
  if (res.status === 403) return { ok: false, error: "not_owner" };
  if (res.status === 404 || errorCodeOf(res) === "not_found")
    return { ok: false, error: "not_found" };
  return { ok: false, error: "unavailable" };
}
