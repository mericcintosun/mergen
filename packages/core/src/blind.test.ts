import { bls12_381 as bls } from "@noble/curves/bls12-381.js";
import { describe, expect, it } from "vitest";
import {
  BadPointError,
  DST,
  G1_BYTES,
  VerificationError,
  blind,
  decodeG1,
  decodeG2,
  evaluate,
  evaluateDirect,
  hashToPoint,
  publicKeyFor,
  randomScalar,
  unblindAndVerify,
} from "./blind";
import { bytesToHex, hexToBytes, utf8ToBytes } from "./encoding";
import { TEST_KEY } from "./test-key";

const NUMBER = "+447700900214";
const sk = TEST_KEY.secretKey;
const pk = TEST_KEY.publicKey;

/** A point on the G1 curve that is not in the prime-order subgroup, compressed by hand. */
function nonSubgroupG1(): Uint8Array {
  const Fp = bls.fields.Fp;
  for (let x = 1n; x < 1000n; x++) {
    let y: bigint;
    try {
      y = Fp.sqrt(Fp.add(Fp.pow(x, 3n), 4n));
    } catch {
      continue;
    }
    const P = bls.G1.Point.fromAffine({ x, y });
    if (P.isTorsionFree()) continue;
    const out = hexToBytes(x.toString(16).padStart(96, "0"));
    const yNeg = Fp.neg(y);
    out[0]! |= 0x80; // compressed flag
    if (y > yNeg) out[0]! |= 0x20; // sort flag: y is the larger root
    return out;
  }
  throw new Error("no non-subgroup point found");
}

describe("hash to curve", () => {
  it("matches the RFC 9380 J.9.1 known answer for msg 'abc'", () => {
    const P = bls.G1.hashToCurve(utf8ToBytes("abc"), {
      DST: "QUUX-V01-CS02-with-BLS12381G1_XMD:SHA-256_SSWU_RO_",
    }).toAffine();
    expect(P.x.toString(16).padStart(96, "0")).toBe(
      "03567bc5ef9c690c2ab2ecdf6a96ef1c139cc0b2f284dca0a9a7943388a49a3aee664ba5379a7655d3c68900be2f6903",
    );
    expect(P.y.toString(16).padStart(96, "0")).toBe(
      "0b9c15f3fe6e5cf4211f346271d7b01c8f3b28be689c8429c85b67af215533311f0b8dfaaa154fa6b88176c229f2885d",
    );
  });

  it("uses the frozen DST and refuses non-E.164 input", () => {
    expect(DST).toBe("MERGEN-V01-CS01-with-BLS12381G1_XMD:SHA-256_SSWU_RO_");
    expect(() => hashToPoint("447700900214")).toThrow(TypeError);
    expect(() => hashToPoint("+4477")).toThrow(TypeError);
  });
});

describe("test key", () => {
  it("publishes the public key that matches its secret", () => {
    expect(bytesToHex(publicKeyFor(sk))).toBe(TEST_KEY.publicKeyHex);
    expect(TEST_KEY.keyVersion).toBe(0);
    expect(TEST_KEY.testKey).toBe(true);
  });
});

describe("blind round trip", () => {
  it("unblindAndVerify(evaluate(blind(x))) equals S = k·H", () => {
    const { blinded, r } = blind(NUMBER);
    expect(blinded.length).toBe(G1_BYTES);
    const evaluated = evaluate(blinded, sk);
    const S = unblindAndVerify(evaluated, r, blinded, pk);
    expect(bytesToHex(S)).toBe(bytesToHex(evaluateDirect(NUMBER, sk)));
  });

  it("sends a different point each time for the same number", () => {
    const a = blind(NUMBER);
    const b = blind(NUMBER);
    expect(bytesToHex(a.blinded)).not.toBe(bytesToHex(b.blinded));
    expect(bytesToHex(unblindAndVerify(evaluate(a.blinded, sk), a.r, a.blinded, pk))).toBe(
      bytesToHex(unblindAndVerify(evaluate(b.blinded, sk), b.r, b.blinded, pk)),
    );
  });

  it("rejects an answer made with the wrong key", () => {
    const { blinded, r } = blind(NUMBER);
    const wrong = evaluate(blinded, randomScalar());
    expect(() => unblindAndVerify(wrong, r, blinded, pk)).toThrow(VerificationError);
  });

  it("rejects a correct answer checked against the wrong public key", () => {
    const { blinded, r } = blind(NUMBER);
    const evaluated = evaluate(blinded, sk);
    expect(() => unblindAndVerify(evaluated, r, blinded, publicKeyFor(randomScalar()))).toThrow(
      VerificationError,
    );
  });

  it("rejects an answer for a different blinded point", () => {
    const a = blind(NUMBER);
    const b = blind("+447700900215");
    expect(() => unblindAndVerify(evaluate(b.blinded, sk), a.r, a.blinded, pk)).toThrow(
      VerificationError,
    );
  });
});

describe("point checks", () => {
  const identity = (() => {
    const b = new Uint8Array(G1_BYTES);
    b[0] = 0xc0; // compressed + infinity
    return b;
  })();

  it("rejects the identity point", () => {
    expect(() => decodeG1(identity)).toThrow(BadPointError);
    expect(() => evaluate(identity, sk)).toThrow(BadPointError);
    const { blinded, r } = blind(NUMBER);
    expect(() => unblindAndVerify(identity, r, blinded, pk)).toThrow(BadPointError);
  });

  it("rejects an off-curve point", () => {
    const off = Uint8Array.from(blind(NUMBER).blinded);
    // Flip low bits of x until the result is not on the curve.
    let rejected = false;
    for (let i = 1; i < 32 && !rejected; i++) {
      off[G1_BYTES - 1]! ^= i;
      try {
        decodeG1(off);
      } catch (e) {
        expect(e).toBeInstanceOf(BadPointError);
        rejected = true;
      }
    }
    expect(rejected).toBe(true);
  });

  it("rejects a point outside the prime-order subgroup", () => {
    const bad = nonSubgroupG1();
    expect(() => decodeG1(bad)).toThrow(BadPointError);
    expect(() => evaluate(bad, sk)).toThrow(BadPointError);
  });

  it("rejects wrong lengths and the G2 identity", () => {
    expect(() => decodeG1(new Uint8Array(47))).toThrow(BadPointError);
    expect(() => decodeG1(bls.G1.Point.BASE.toBytes(false))).toThrow(BadPointError);
    const g2Identity = new Uint8Array(96);
    g2Identity[0] = 0xc0;
    expect(() => decodeG2(g2Identity)).toThrow(BadPointError);
    expect(() => decodeG2(pk)).not.toThrow();
  });

  it("refuses out-of-range scalars", () => {
    const { blinded } = blind(NUMBER);
    expect(() => evaluate(blinded, 0n)).toThrow(RangeError);
    expect(() => evaluate(blinded, bls.fields.Fr.ORDER)).toThrow(RangeError);
  });
});
