import { lookupKeyFromHex, TEST_LOOKUP_KEY, type LookupKey } from "@mergenpay/core";

/** The settings that choose the key of this service. */
export type KeyEnv = {
  /** "mainnet" for Stellar's main network. Anything else is the test network. */
  MERGEN_NETWORK?: string;
  /** The secret of this host's own lookup key: 64 hex characters. Never part of an answer. */
  LOOKUP_SECRET?: string;
  /** The version of that key, a whole number from 1. */
  LOOKUP_KEY_VERSION?: string;
};

/** The key with this secret and version, or null when either is malformed. */
function keyFrom(secret: string, version: string): LookupKey | null {
  try {
    return lookupKeyFromHex(secret, /^[0-9]+$/.test(version) ? Number(version) : 0);
  } catch {
    return null;
  }
}

/** Making the key from its secret takes a few milliseconds, so the last one is kept. */
let last: { secret: string; version: string; key: LookupKey | null } | null = null;

/**
 * The key this service evaluates with: its own when it has one, and otherwise the PUBLISHED
 * TEST KEY, with which anyone can compute every identifier.
 *
 * Null means the host is not ready: its own key is malformed, or it runs on the main network
 * without one. The test key never takes the place of a key that should be there. The number
 * service (services/attester/src/settings.ts) chooses its key by the same rules.
 */
export function lookupKeyOf(env: KeyEnv): LookupKey | null {
  const secret = env.LOOKUP_SECRET ?? "";
  const version = env.LOOKUP_KEY_VERSION ?? "";
  if (!secret) return env.MERGEN_NETWORK === "mainnet" ? null : TEST_LOOKUP_KEY;
  if (last?.secret !== secret || last.version !== version) {
    last = { secret, version, key: keyFrom(secret, version) };
  }
  return last.key;
}
