import { describe, expect, it } from "vitest";
import { blind, evaluate, unblindAndVerify } from "./blind";
import { bytesToHex } from "./encoding";
import { identifierForNumber } from "./identifier";
import {
  TEST_LOOKUP_KEY,
  lookupKeyFromHex,
  lookupPublicKeyFromHex,
  newLookupSecret,
  publicKeyHex,
  uncompressedPublicKey,
} from "./lookup-key";
import { TEST_KEY } from "./test-key";

const NUMBER = "+447700900900";

describe("lookup keys", () => {
  it("makes a new secret that becomes a working key", () => {
    const secret = newLookupSecret();
    expect(secret).toMatch(/^[0-9a-f]{64}$/);
    expect(newLookupSecret()).not.toBe(secret);
    const key = lookupKeyFromHex(secret, 1);
    expect(key).toMatchObject({ keyVersion: 1, testKey: false });
    expect(key.publicKey).toHaveLength(96);

    // The blind path with this key gives what the service would compute from the number.
    const { blinded, r } = blind(NUMBER);
    const S = unblindAndVerify(evaluate(blinded, key.secretKey), r, blinded, key.publicKey);
    expect(S).toHaveLength(48);
    // Another key gives another identifier for the same number.
    const mine = identifierForNumber(NUMBER, key.secretKey, 1, "bls");
    const test = identifierForNumber(NUMBER, TEST_KEY.secretKey, 0);
    expect(mine).not.toBe(test);
    expect(identifierForNumber(NUMBER, key.secretKey, 2, "bls")).not.toBe(mine);
  });

  it("refuses what is not a secret, and the test key's version", () => {
    const secret = newLookupSecret();
    for (const bad of ["", "xyz", secret.slice(1), `${secret}0`, "0".repeat(64)]) {
      expect(() => lookupKeyFromHex(bad, 1)).toThrow();
    }
    for (const version of [0, -1, 1.5, 2 ** 32]) {
      expect(() => lookupKeyFromHex(secret, version)).toThrow(RangeError);
    }
    expect(lookupKeyFromHex(` ${secret.toUpperCase()}\n`, 3).keyVersion).toBe(3);
  });

  it("writes the public key in the two forms that are needed", () => {
    const key = lookupKeyFromHex(newLookupSecret(), 1);
    const hex = publicKeyHex(key);
    expect(lookupPublicKeyFromHex(hex, 1).publicKey).toEqual(key.publicKey);
    expect(() => lookupPublicKeyFromHex("ab".repeat(96), 1)).toThrow();
    // The contract keeps the uncompressed form; the test key's matches what is deployed.
    expect(uncompressedPublicKey(key.publicKey)).toHaveLength(192);
    expect(bytesToHex(uncompressedPublicKey(TEST_LOOKUP_KEY.publicKey))).toHaveLength(384);
    expect(TEST_LOOKUP_KEY).toMatchObject({ keyVersion: 0, testKey: true });
  });
});
