import { describe, expect, it } from "vitest";
import { blind, evaluate, evaluateDirect, unblindAndVerify } from "./blind";
import { bytesToHex, concatBytes, u32be, utf8ToBytes } from "./encoding";
import {
  deriveIdentifier,
  deriveNumberIdentifier,
  derivePepper,
  identifierForNumber,
} from "./identifier";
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

// Real numbers. The vectors come from a second implementation: the one that made the inputs for
// the first proofs of circuits/telegram-number, so these are the bytes that the circuit works
// out. A change here means that no proof fits any more. Made-up numbers only.
describe("identifier v2, which has the number inside", () => {
  const pepper = Uint8Array.from({ length: 32 }, (_, i) => i);

  it("is stable for fixed vectors, from the shortest number to the longest", () => {
    for (const [number, keyVersion, identifier] of [
      ["+12125550123", 0, "5792686694b283e9f6dfb1429fb48067ba813454e2cd0f85565f18e77baefe03"],
      ["+12125550123", 1, "15c79127c7fc9186d424dd28ace17e735346e99105e1004c1eb4def89b3164ce"],
      ["+12125550199", 1, "995cbff87dae5af4b476aa3148ee54bd79200533e3569c33ad4dc781b0c40cd7"],
      ["+1212555", 1, "5b14e1dbd6149f05cbcd05a772474d372574231d9f06dd82d8bd4f5455ebdb9c"],
      [
        "+121255501234567",
        4_294_967_295,
        "b5a68235f229bb3b39fa01b6a7cfca6d639bd14693313d0c2bd0350a53840cb7",
      ],
    ] as const) {
      expect(deriveNumberIdentifier(number, pepper, keyVersion)).toBe(identifier);
    }
  });

  it("comes from the same pepper as v1, and is another identifier", () => {
    const real = identifierForNumber("+12125550123", sk, v, "bls-test-key", 2);
    expect(real).toBe("d4387d8b0f37a36be075b803f36d37ac874bed0863a4fa1214d437c05f40f91d");
    expect(identifierForNumber("+12125550123", sk, v)).not.toBe(real);
    expect(identifierForNumber(SAMPLE_NUMBER, sk, v, "bls-test-key", 2)).toBe(
      "d34549e04837fb8aa8dd35ce8cb0be5b5248bf416ab3e0bc69617a2fcd1db177",
    );
  });

  it("matches an independent WebCrypto computation", async () => {
    // 12125550123 is 0x2d2bd362b, here in seven bytes.
    const digits = Uint8Array.of(0x00, 0x00, 0x02, 0xd2, 0xbd, 0x36, 0x2b);
    const text = concatBytes(utf8ToBytes("mergen/v2/id"), u32be(1), pepper, digits);
    const id = new Uint8Array(await crypto.subtle.digest("SHA-256", text));
    expect(bytesToHex(id)).toBe(deriveNumberIdentifier("+12125550123", pepper, 1));
  });

  it("refuses what is no number, and a pepper of another length", () => {
    for (const bad of ["12125550123", "+0212555", "+1212555012345678", "+1 212 555", ""]) {
      expect(() => deriveNumberIdentifier(bad, pepper, 1)).toThrow(TypeError);
    }
    expect(() => deriveNumberIdentifier("+12125550123", pepper.slice(1), 1)).toThrow(TypeError);
  });
});
