import {
  identifierForNumber,
  type IdentifierMode,
  type IdentifierVersion,
  type LookupKey,
} from "@mergenpay/core";
import type { Settings } from "./settings";

export type { IdentifierMode };

/** How identifiers are made with this key: the test key is always named as such. */
export function modeOfKey(key: LookupKey): IdentifierMode {
  return key.testKey ? "bls-test-key" : "bls";
}

/** The mode of the stand-in store. "hmac-dev" is a labelled fallback for the test key only. */
export function standInMode(env: Pick<Settings, "IDENTIFIER_MODE">, key: LookupKey) {
  return key.testKey && env.IDENTIFIER_MODE === "hmac-dev" ? "hmac-dev" : modeOfKey(key);
}

/**
 * Derives the record identifier for an E.164 number, server side, with the key in use. A number
 * has two: version 1 where somebody with a key vouches for it, and version 2 under the contract
 * for real numbers. With the published test key anyone can do the same, which is acceptable only
 * for fictional demo numbers.
 */
export function deriveIdentifier(
  e164: string,
  mode: IdentifierMode,
  key: LookupKey,
  version: IdentifierVersion = 1,
): string {
  return identifierForNumber(e164, key.secretKey, key.keyVersion, mode, version);
}
