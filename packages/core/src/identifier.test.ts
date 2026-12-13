import { describe, expect, it } from "vitest";
import { blind, evaluate, evaluateDirect, unblindAndVerify } from "./blind";
import { bytesToHex, concatBytes, u32be, utf8ToBytes } from "./encoding";
import { deriveIdentifier, derivePepper, identifierForNumber } from "./identifier";
import { SAMPLE_NUMBER } from "./phone";
import { TEST_KEY } from "./test-key";

const sk = TEST_KEY.secretKey;
const v = TEST_KEY.keyVersion;

// Fixed vectors with the published test key (keyVersion 0). Changing any of these
// means the identifier spec changed, and every record would have to be re-registered.
const VECTORS = {
  sampleS:
    "b1ce3b724cdf211871cbcd230e5f0878cca39a754e74c5f37f2b55772bfbaa51fb89a14f9b5f2d7d22deb7409e1a4f07",
  samplePepper: "01f63ca86ac655aec89963a4a75a004844ed438c7aba2403e12a8eec07a333ec",
  sampleId: "c50d6d5b11641d167c57a3626292628f5e37207e435ed033a44b56bc394aac2e",
  id214: "9b919fbe78f5cc3912a6264fc826373a5a9f9b6f49c27d5520b83200459c05c3",
  sampleHmacDev: "f752e4d40c9b6a19b45c9feb54264cf0fa80dcf07b88f01a4aaa2b5a0b82d6c4",
};

describe("identifier", () => {
  it("is stable for fixed vectors", () => {
    const S = evaluateDirect(SAMPLE_NUMBER, sk);
    expect(bytesToHex(S)).toBe(VECTORS.sampleS);
    expect(bytesToHex(derivePepper(S, v))).toBe(VECTORS.samplePepper);
    expect(identifierForNumber(SAMPLE_NUMBER, sk, v)).toBe(VECTORS.sampleId);
    expect(identifierForNumber("+447700900214", sk, v)).toBe(VECTORS.id214);
  });

  it("matches an independent WebCrypto computation of HKDF and SHA-256", async () => {
    const S = evaluateDirect(SAMPLE_NUMBER, sk);
    const ikm = await crypto.subtle.importKey("raw", S, "HKDF", false, ["deriveBits"]);
    const info = concatBytes(utf8ToBytes("mergen/v1/pepper"), u32be(v));
    const pepper = new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info },
        ikm,
        256,
      ),
    );
    expect(bytesToHex(pepper)).toBe(VECTORS.samplePepper);
    const id = new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        concatBytes(utf8ToBytes("mergen/v1/id"), u32be(v), pepper),
      ),
    );
    expect(bytesToHex(id)).toBe(VECTORS.sampleId);
  });

  it("gives the same identifier on the blind path as on the server path", () => {
    const { blinded, r } = blind(SAMPLE_NUMBER);
    const S = unblindAndVerify(evaluate(blinded, sk), r, blinded, TEST_KEY.publicKey);
    expect(deriveIdentifier(derivePepper(S, v), v)).toBe(identifierForNumber(SAMPLE_NUMBER, sk, v));
  });

  it("depends on the key version", () => {
    expect(identifierForNumber(SAMPLE_NUMBER, sk, 1)).not.toBe(VECTORS.sampleId);
  });

  it("has a labelled hmac-dev fallback that is stable and different from the spec", () => {
    const id = identifierForNumber(SAMPLE_NUMBER, sk, v, "hmac-dev");
    expect(id).toBe(VECTORS.sampleHmacDev);
    expect(id).not.toBe(VECTORS.sampleId);
    expect(id).toMatch(/^[0-9a-f]{64}$/);
  });

  it("refuses non-E.164 input", () => {
    expect(() => identifierForNumber("07700900214", sk, v)).toThrow(TypeError);
  });
});
