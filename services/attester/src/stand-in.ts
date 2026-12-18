import { base64ToBytes, type LookupKey } from "@mergenpay/core";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { chainOf } from "./chain";
import { SAMPLE_SLOT, slotIdentifier } from "./demo-numbers";
import { standInMode } from "./derive";
import { iso, unixNow } from "./http";
import type { RecordStore, StoredRecord } from "./record-store";
import { networkOf, type Settings } from "./settings";

/**
 * Working with the local record store that stands in for the directory contract, for
 * development on a machine that has no contract configured. See record-store.ts.
 */

const SAMPLE_TTL_MS = 90 * 24 * 3600 * 1000;
const MAX_CLOCK_SKEW_S = 120;

/** It exists only for development on the test network, and only without a contract. */
export function hasStandIn(env: Settings): boolean {
  return networkOf(env) === "testnet" && chainOf(env) === null;
}

export function standIn(env: Env): DurableObjectStub<RecordStore> {
  // One instance holds every record, so picking a number and unlinking are atomic.
  return env.RECORDS.get(env.RECORDS.idFromName("records"));
}

/** A stored record in the shape that lookups return everywhere. */
export function standInView(env: Settings, key: LookupKey, r: StoredRecord) {
  return {
    identifier: r.identifier,
    owner: r.owner,
    source: r.source,
    claimedAt: iso(r.claimedAt),
    ownerSince: iso(r.ownerSince),
    mark: r.mark,
    markSince: iso(r.markSince),
    expiresAt: iso(r.expiresAt),
    store: "stand-in" as const,
    identifierMode: standInMode(env, key),
  };
}

// The sample payee is written once per running copy when SEED_OWNER is set.
let seededFor: string | null = null;

export async function ensureSample(env: Settings, key: LookupKey): Promise<void> {
  const owner = env.SEED_OWNER;
  if (!owner || !StrKey.isValidEd25519PublicKey(owner) || seededFor === owner) return;
  const at = Date.parse(env.SEED_AT ?? "");
  const seededAt = Number.isFinite(at) ? at : Date.now();
  await standIn(env).ensureSeed(
    slotIdentifier(SAMPLE_SLOT, standInMode(env, key), key),
    owner,
    seededAt,
    SAMPLE_TTL_MS,
  );
  seededFor = owner;
}

/**
 * Checks an ed25519 signature by `owner` over `message` (UTF-8 bytes). The store has no
 * contract that would ask the owner, so a signed message takes its place. Accepts the raw
 * signature (Keypair.sign) and the one of wallets that add the SEP-53 prefix.
 */
export function signatureOk(owner: string, message: string, sig: string, ts: number): boolean {
  if (Math.abs(unixNow() - ts) > MAX_CLOCK_SKEW_S) return false;
  try {
    const signature = base64ToBytes(sig);
    if (signature.length !== 64) return false;
    const keypair = Keypair.fromPublicKey(owner);
    const bytes = new TextEncoder().encode(message);
    return keypair.verify(bytes, signature) || keypair.verifyMessage(bytes, signature);
  } catch {
    return false;
  }
}
