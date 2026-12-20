// TEST KEY. PUBLIC. NEVER DEPLOY.
//
// Everything in this file is published on purpose so that tests and local
// development can run without any secret. Because the secret scalar is public,
// anyone can compute the identifier of any number with it: it gives no privacy
// at all. A real deployment uses a key generated offline and held as a secret,
// with its own key version; this file must never be used outside tests and
// local development.

import { hexToBytes } from "./encoding";

/** Key version of the published test key. */
export const TEST_KEY_VERSION = 0;

/**
 * Published test key for the blind BLS evaluation (BLS12-381).
 * secretKey is SHA-256("rehber/test-key/v0: public, for tests and local development only, never deploy") mod r.
 * ("rehber" is Turkish for "directory", the project's working name when the keys were made.)
 * publicKey is secretKey·G2, compressed (96 bytes).
 */
export const TEST_KEY = Object.freeze({
  testKey: true as const,
  keyVersion: TEST_KEY_VERSION,
  secretKey: 0x1599ec5cee86a855a6d20a27d9076edaf9f23b9865fe9ed0cccbd558d15ba881n,
  publicKeyHex:
    "b631cd0775ef14c412eaefd45e2c575102bed12995041cabeaacfca07186fdd14544948a8f2680289be3323f11f4952017a0dda55f114d004525810dcdc248d5ab80effad9b192d0209866dabd0709abbd546c1947f3c90f6a9c8d4e620c151c",
  get publicKey(): Uint8Array {
    return hexToBytes(this.publicKeyHex);
  },
});

/**
 * Published HMAC key for the "hmac-dev" fallback identifier mode.
 * SHA-256("rehber/hmac-dev-key/v0: public, for local development only, never deploy").
 * Only used when IDENTIFIER_MODE=hmac-dev. Public, so it hides nothing.
 */
export const HMAC_DEV_KEY_HEX = "e6e51c32ece0cc842af7b1c59d9d3caee93571d5695f20fba503439af9ab7fe6";
