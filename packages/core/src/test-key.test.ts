import { bls12_381 as bls } from "@noble/curves/bls12-381.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { describe, expect, it } from "vitest";
import { bytesToHex, utf8ToBytes } from "./encoding";
import { HMAC_DEV_KEY_HEX, TEST_KEY } from "./test-key";
// @ts-expect-error Vite gives the file as text. This package has no types for that, on purpose.
import source from "./test-key.ts?raw";

const hashOf = (text: string) => bytesToHex(sha256(utf8ToBytes(text)));

describe("the published keys", () => {
  it("are made from the texts that the comments above them name", () => {
    // Read from the comments themselves, so that a comment cannot say one thing and the key another.
    const texts = [...(source as string).matchAll(/SHA-256\("([^"]+)"\)/g)].map(
      ([, text]) => text!,
    );
    expect(texts).toEqual([
      "rehber/test-key/v0: public, for tests and local development only, never deploy",
      "rehber/hmac-dev-key/v0: public, for local development only, never deploy",
    ]);
    const [forTestKey, forHmacKey] = texts as [string, string];
    expect(BigInt(`0x${hashOf(forTestKey)}`) % bls.fields.Fr.ORDER).toBe(TEST_KEY.secretKey);
    expect(hashOf(forHmacKey)).toBe(HMAC_DEV_KEY_HEX);
  });
});
