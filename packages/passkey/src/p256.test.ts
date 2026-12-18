import { describe, expect, it } from "vitest";
import { randomBytes, utf8, type Bytes } from "./bytes";
import { derOf } from "./fake-authenticator";
import { compactSignature, isSignedBy } from "./p256";

const ORDER = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const numberIn = (bytes: Uint8Array) =>
  bytes.reduce((value, byte) => (value << 8n) | BigInt(byte), 0n);
const bytesOf = (value: bigint) =>
  Uint8Array.from({ length: 32 }, (_, i) => Number((value >> BigInt(8 * (31 - i))) & 0xffn));

describe("a passkey's signature, as Stellar takes it", () => {
  it("is the two numbers side by side, whatever their length in DER", () => {
    for (const [r, s] of [
      [1n, 1n],
      [0x80n, 0xffn],
      [ORDER - 1n, 5n],
      [1n << 248n, (1n << 200n) + 7n],
    ] as const) {
      const compact = new Uint8Array([...bytesOf(r), ...bytesOf(s)]);
      expect(compactSignature(derOf(compact))).toEqual(compact);
    }
  });

  it("has its second number in the lower half", () => {
    const der = derOf(new Uint8Array([...bytesOf(3n), ...bytesOf(ORDER - 9n)]));
    const compact = compactSignature(der);
    expect(numberIn(compact.subarray(32))).toBe(9n);
    expect(numberIn(compact.subarray(0, 32))).toBe(3n);
  });

  it("is nothing else than one signature", () => {
    const good = derOf(new Uint8Array([...bytesOf(3n), ...bytesOf(4n)]));
    const bad: Uint8Array[] = [
      new Uint8Array(0),
      good.subarray(0, good.length - 1),
      new Uint8Array([...good, 0]),
      new Uint8Array([0x31, ...good.subarray(1)]),
      derOf(new Uint8Array([...bytesOf(ORDER), ...bytesOf(4n)])),
      new Uint8Array([0x30, 6, 2, 1, 0, 2, 1, 4]),
      new Uint8Array([0x30, 4, 2, 1, 3, 2]),
    ];
    for (const der of bad) expect(() => compactSignature(der)).toThrow(TypeError);
  });
});

describe("whether a passkey signed something", () => {
  it("is checked against its public key, and never throws", async () => {
    const keys = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
      "sign",
      "verify",
    ])) as CryptoKeyPair;
    const publicKey = new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey));
    const authenticatorData = randomBytes(37);
    const clientData = utf8('{"type":"webauthn.get"}');
    const note = new Uint8Array(await crypto.subtle.digest("SHA-256", clientData));
    const compact = await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      keys.privateKey,
      new Uint8Array([...authenticatorData, ...note]),
    );
    const answer = { authenticatorData, clientData, signature: derOf(new Uint8Array(compact)) };
    expect(await isSignedBy(publicKey, answer)).toBe(true);
    expect(await isSignedBy(publicKey, { ...answer, clientData: utf8("{}") })).toBe(false);
    expect(await isSignedBy(publicKey, { ...answer, signature: randomBytes(70) })).toBe(false);
    expect(await isSignedBy(randomBytes(65) as Bytes, answer)).toBe(false);
  });
});
