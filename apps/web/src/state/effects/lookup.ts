/**
 * Looking a number up: what the Pay screen shows, and what is asked again when Stellar refused
 * a payment.
 *
 * With config.pepperUrl set the SDK takes the blind path, so only a blinded point leaves the
 * tab. With it empty, the server path sends the number in a POST body.
 *
 * A real number is not looked up without the blind lookup service. Where a contract vouches for
 * real numbers (config.directory.telegram, as in both deployments), the SDK sends such a number
 * nowhere on the server path, and the look-up comes back as "unavailable". There a service
 * would say which record is the number's, and this device could not check its answer.
 */
import { PRACTICE_RANGE, type ResolveResult } from "@mergenpay/sdk";
import type { LookupResult, Tray } from "../machine";
import type { Shared } from "./context";

/** How many practice numbers are tried before one is left to chance. */
const PRACTICE_TRIES = 4;

export function createLookupEffects({ dispatch, config, sdk, now }: Shared) {
  /** One look-up, the way this app is set up to make them. Never throws. */
  async function resolve(e164: string): Promise<ResolveResult> {
    try {
      return await sdk.resolvePhone(e164, {
        attesterUrl: config.attesterUrl,
        pepperUrl: config.pepperUrl || undefined,
        lookupKey: config.lookupKey,
        directory: config.directory,
      });
    } catch {
      return { status: "unavailable" };
    }
  }

  /** Looks a number up for the Pay screen. The path comes back in the result. */
  async function lookup(seq: number, e164: string): Promise<void> {
    const result = toLookupResult(await resolve(e164));
    dispatch({ type: "LOOKUP_RESULT", seq, result, at: now() });
  }

  /**
   * Looks the number up once more after Stellar refused a payment. The person may have had the
   * confirm step open for minutes, and the owner may have unlinked the number, or moved it to
   * another wallet, in the meantime. True when it still leads to the wallet they confirmed, by
   * the same word; otherwise the tray says what changed, and nothing is sent.
   */
  async function stillTheRecipient(tray: Extract<Tray, { kind: "sending" }>): Promise<boolean> {
    const { e164, destination, record } = tray.recipient;
    const result = await resolve(e164);
    if (
      result.status === "found" &&
      result.destination === destination &&
      result.record.attester === record.attester
    )
      return true;
    dispatch({ type: "RECIPIENT_LOST", result: toLookupResult(result), at: now() });
    return false;
  }

  /** The number was linked again since it was checked: it has to be checked once more. */
  async function linkedAgain(tray: Extract<Tray, { kind: "sending" }>): Promise<null> {
    const result = toLookupResult(await resolve(tray.recipient.e164));
    dispatch({ type: "RECIPIENT_LOST", result, at: now() });
    return null;
  }

  /**
   * A practice number that leads to nobody right now. There are a hundred for everybody, and one
   * that is linked stays so for a day: with one by chance, whoever practises can be told only
   * afterwards that somebody else has it. Null when none was found, or nobody could say.
   */
  async function freePracticeNumber(): Promise<string | null> {
    for (let tries = 0; tries < PRACTICE_TRIES; tries++) {
      const one = Math.floor(Math.random() * PRACTICE_RANGE.size);
      const number = `+${Number(PRACTICE_RANGE.first) + one}`;
      const { status } = await resolve(number);
      if (status === "none" || status === "expired") return number;
      if (status !== "found") return null;
    }
    return null;
  }

  return { lookup, stillTheRecipient, linkedAgain, freePracticeNumber };
}

export type LookupEffects = ReturnType<typeof createLookupEffects>;

/** The SDK's answer, reduced to the fields the state keeps. */
function toLookupResult(r: ResolveResult): LookupResult {
  switch (r.status) {
    case "found":
      return {
        status: "found",
        path: r.path,
        e164: r.e164,
        record: {
          identifier: r.record.identifier,
          attester: r.record.attester,
          owner: r.record.owner,
          source: r.record.source,
          claimedAt: r.record.claimedAt,
          ownerSince: r.record.ownerSince,
          expiresAt: r.record.expiresAt,
          mark: r.record.mark,
          markSince: r.record.markSince,
        },
        destination: r.destination,
      };
    case "none":
    case "conflict":
    case "invalid":
      return { status: r.status, path: r.path };
    case "expired":
      return { status: "expired", path: r.path, expiredAt: r.expiredAt };
    case "rate_limited":
      return { status: "rate_limited", retryAfter: r.retryAfter };
    case "unavailable":
      return { status: "unavailable" };
  }
}
