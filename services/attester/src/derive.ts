import { identifierForNumber, TEST_KEY } from "@mergen/core";

export type IdentifierMode = "bls-test-key" | "hmac-dev";

export function identifierMode(env: Env): IdentifierMode {
  return env.IDENTIFIER_MODE === "hmac-dev" ? "hmac-dev" : "bls-test-key";
}

/**
 * Derives the record identifier for an E.164 number, server side.
 * Uses the PUBLISHED TEST KEY from @mergen/core (public, never deploy). Anyone holding this
 * key can recompute identifiers from numbers; that is acceptable only for fictional demo numbers.
 */
export function deriveIdentifier(e164: string, mode: IdentifierMode): string {
  return identifierForNumber(e164, TEST_KEY.secretKey, TEST_KEY.keyVersion, mode);
}
