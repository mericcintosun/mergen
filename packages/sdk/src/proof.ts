/**
 * Linking a real phone number: the person proves to the number service that it is theirs, by
 * logging in with Telegram, and the service then vouches for it as it does for a demo number.
 *
 * The app opens Telegram's own login window with the `clientId` and the `nonce` from
 * `startNumberProof`, and gets an `idToken` back, which says which number the account has.
 * Nothing here talks to Telegram, and the number is neither stored nor logged.
 *
 * Only on the test network, and only on a deployment with a lookup key of its own.
 */
import { settlePlaces, type Places } from "./deployment";
import { errorCodeOf, getFetch, isObject, joinUrl, requestJson, retryAfterOf } from "./http";
import { linkWithVoucher, parseVoucher, type ClaimResult, type OnNumber } from "./link";
import { addressOf, type Owner } from "./owner";

/** What the login window needs. `nonce` ties the proof to one owner and to a few minutes. */
export type NumberProof = { clientId: string; nonce: string; expiresAt: string };

const E164 = /^\+[1-9][0-9]{6,14}$/;

/** Asks the service to start a proof. Null when this service does not take real numbers. */
export async function startNumberProof(
  opts: Pick<Places, "deployment" | "attesterUrl"> & { owner: string; fetch?: typeof fetch },
): Promise<NumberProof | null> {
  const { attesterUrl } = settlePlaces(opts);
  const url = joinUrl(attesterUrl, "/v1/numbers/telegram/start");
  const res = await requestJson(getFetch(opts.fetch), url, {
    method: "POST",
    body: { owner: opts.owner },
  });
  if (!res || res.status !== 200 || !isObject(res.body)) return null;
  const { clientId, nonce, expiresAt } = res.body;
  if (typeof nonce !== "string" || typeof expiresAt !== "string") return null;
  if (typeof clientId !== "string" && typeof clientId !== "number") return null;
  return { clientId: String(clientId), nonce, expiresAt };
}

/** The number inside an id token, as the person's own device reads it. Null when there is none. */
export function numberInToken(idToken: string): string | null {
  try {
    const payload = idToken.split(".")[1] ?? "";
    const bytes = Uint8Array.from(atob(payload.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
      c.charCodeAt(0),
    );
    const claims: unknown = JSON.parse(new TextDecoder().decode(bytes));
    const digits = isObject(claims) ? claims.phone_number : null;
    const number = typeof digits === "string" ? `+${digits.replace(/^\+/, "")}` : "";
    return E164.test(number) ? number : null;
  } catch {
    return null;
  }
}

/**
 * Links the number that the proof is for. The service checks the token; this side checks that
 * the voucher it gives is for exactly that number and this owner, and then links it the way a
 * demo number is linked. "not_proven" when the service did not accept the proof.
 */
export async function claimProvenNumber(
  opts: Places & {
    owner: Owner;
    nonce: string;
    idToken: string;
    /** Called before the link is sent, so that a screen can show the number meanwhile. */
    onNumber?: OnNumber;
    fetch?: typeof fetch;
  },
): Promise<ClaimResult> {
  const places = settlePlaces(opts);
  const { directory } = places;
  if (!directory) return { ok: false, error: "unavailable" };
  const url = joinUrl(places.attesterUrl, "/v1/numbers/telegram");
  const { nonce, idToken } = opts;
  const res = await requestJson(getFetch(opts.fetch), url, {
    method: "POST",
    body: { owner: addressOf(opts.owner), nonce, idToken },
  });
  if (!res) return { ok: false, error: "unavailable" };
  if (res.status === 400 || res.status === 401 || res.status === 403) {
    return { ok: false, error: "not_proven" };
  }
  if (res.status === 409) {
    return { ok: false, error: errorCodeOf(res) === "not_proven" ? "not_proven" : "taken" };
  }
  if (res.status === 429) {
    return { ok: false, error: "rate_limited", retryAfter: retryAfterOf(res) };
  }
  if (res.status !== 201 || !isObject(res.body)) return { ok: false, error: "unavailable" };

  const { number } = res.body;
  const voucher = parseVoucher(res.body.voucher);
  if (typeof number !== "string" || !voucher) return { ok: false, error: "unavailable" };
  // The service may vouch for the number in the token and for no other one.
  if (number !== numberInToken(idToken)) return { ok: false, error: "bad_voucher" };
  return linkWithVoucher({
    number,
    voucher,
    owner: opts.owner,
    directory,
    pay: places.pay,
    identify: places,
    onNumber: opts.onNumber,
    fetch: opts.fetch,
  });
}
