import { lookupKeyFromHex, publicKeyHex, TEST_LOOKUP_KEY, type LookupKey } from "@mergenpay/core";
import { MAINNET, TESTNET } from "@mergenpay/sdk";

/**
 * What the number service reads from its host.
 *
 * `Env` has the settings of the local Worker (wrangler.jsonc). The ones below are for a host
 * that runs on the main network, or with a lookup key of its own. The local Worker needs none
 * of them.
 */
export type Settings = Env & {
  /** "mainnet" for Stellar's main network. Anything else is the test network. */
  MERGEN_NETWORK?: string;
  /** The passphrase of another test network. The main network always uses its own. */
  NETWORK_PASSPHRASE?: string;
  /** The attester's public address (G...), for a host that only reads and holds no key. */
  ATTESTER_ADDRESS?: string;
  /** A second Soroban RPC, asked when the first one cannot answer. */
  RPC_URL_FALLBACK?: string;
  /** The secret of this host's own lookup key: 64 hex characters. Never part of an answer. */
  LOOKUP_SECRET?: string;
  /** The version of that key, a whole number from 1. */
  LOOKUP_KEY_VERSION?: string;
  /**
   * The mandate contract (C...): with it, this service can trigger a standing order that is
   * due. Without it, /v1/orders/run is not there.
   */
  MANDATE_CONTRACT_ID?: string;
  /**
   * The contract that vouches for real numbers (C...), on the test network only. With it, this
   * host's own attester counts for made-up numbers and for nothing else.
   */
  TELEGRAM_ATTESTER?: string;
  /**
   * The practice contract (C...), on the test network only. It believes a key that everybody
   * knows, and counts for +1 212 555 0100 to 0199 and for nothing else.
   */
  PRACTICE_ATTESTER?: string;
};

export type Network = "testnet" | "mainnet";

export function networkOf(env: Pick<Settings, "MERGEN_NETWORK">): Network {
  return env.MERGEN_NETWORK === "mainnet" ? "mainnet" : "testnet";
}

export function passphraseOf(env: Settings): string {
  if (networkOf(env) === "mainnet") return MAINNET.networkPassphrase;
  return env.NETWORK_PASSPHRASE || TESTNET.networkPassphrase;
}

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
 * The key that identifiers are made with: this host's own when it has one, and otherwise the
 * PUBLISHED TEST KEY, which hides nothing and is good for made-up numbers only.
 *
 * Null means the host is not ready: its own key is malformed, or it runs on the main network
 * without one. The test key never takes the place of a key that should be there.
 */
export function lookupKeyOf(
  env: Pick<Settings, "MERGEN_NETWORK" | "LOOKUP_SECRET" | "LOOKUP_KEY_VERSION">,
): LookupKey | null {
  const secret = env.LOOKUP_SECRET ?? "";
  const version = env.LOOKUP_KEY_VERSION ?? "";
  if (!secret) return networkOf(env) === "mainnet" ? null : TEST_LOOKUP_KEY;
  if (last?.secret !== secret || last.version !== version) {
    last = { secret, version, key: keyFrom(secret, version) };
  }
  return last.key;
}

/** Whether `key` is the one with this version and public half (hex), for a host that checks. */
export function isLookupKey(key: LookupKey | null, version: number, publicHex: string): boolean {
  return key !== null && key.keyVersion === version && publicKeyHex(key) === publicHex;
}
