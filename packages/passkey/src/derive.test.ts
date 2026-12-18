import { describe, expect, it } from "vitest";
import {
  HANDLE_SEAL_INFO,
  PRF_INPUT,
  SEAL_INFO,
  SEED_INFO,
  addressOf,
  deriveKeys,
  sealKeyOfHandle,
} from "./derive";
import type { Bytes } from "./bytes";

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
/** Stands in for a passkey's answer: the bytes 00, 01, 02 ... 1f. */
const answer = (): Bytes => Uint8Array.from({ length: 32 }, (_, i) => i);

/** What a key makes of one text. A key that cannot be read out is compared by what it does. */
async function boxOf(key: CryptoKey): Promise<string> {
  const text = new TextEncoder().encode("same key, same text");
  const box = await crypto.subtle.encrypt({ name: "AES-GCM", iv: new Uint8Array(12) }, key, text);
  return hex(new Uint8Array(box));
}
function knownKey(raw: string): Promise<CryptoKey> {
  const bytes = Uint8Array.from(raw.match(/../g)!, (pair) => Number.parseInt(pair, 16));
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt"]);
}

describe("the frozen derivation", () => {
  /**
   * If one of these fails, the change must not ship: everybody's wallet would turn into
   * another, empty one. The values were worked out apart from this code, once with Node's
   * crypto module and once with the openssl command:
   *
   *   openssl kdf -keylen 32 -kdfopt digest:SHA256 -kdfopt hexkey:000102…1f \
   *     -kdfopt info:mergen/passkey/v1/stellar-ed25519 HKDF
   */
  it("asks and labels with exactly these words", () => {
    expect(PRF_INPUT).toBe("mergen/passkey/v1");
    expect(SEED_INFO).toBe("mergen/passkey/v1/stellar-ed25519");
    expect(SEAL_INFO).toBe("mergen/passkey/v1/local-data");
    expect(HANDLE_SEAL_INFO).toBe("mergen/passkey/v1/smart/local-data");
  });

  it("gives this account for this answer", async () => {
    const { seed } = await deriveKeys(answer());
    expect(hex(seed)).toBe("b83602bfd9ec7dbb7cefff4ca8b5d678e715ba1482444315a59312670761a4e3");
    expect(addressOf(seed)).toBe("GDXQY6D2C5YQZWIAWR4Z7K4MSRAYR3GXBA5B263DHIO2D3N4FL6PB3R7");
  });

  it("gives this key for local data", async () => {
    const { sealKey } = await deriveKeys(answer());
    const raw = "97cb5f2fb83a0cced8d04156b4216d71f15e735e43ff40cfb5d3cb9c5ff2d647";
    expect(await boxOf(sealKey)).toBe(await boxOf(await knownKey(raw)));
  });

  it("gives this one for local data of a smart wallet", async () => {
    const sealKey = await sealKeyOfHandle(answer());
    const raw = "82234bc01c2ec0718cb1886d96483e5f2538aa853d87f72a04bc53ea9611973f";
    expect(await boxOf(sealKey)).toBe(await boxOf(await knownKey(raw)));
    expect(sealKey.extractable).toBe(false);
  });
});

describe("the secrets", () => {
  it("never leave the key for local data readable", async () => {
    const { sealKey } = await deriveKeys(answer());
    expect(sealKey.extractable).toBe(false);
    await expect(crypto.subtle.exportKey("raw", sealKey)).rejects.toThrow();
  });

  it("wipe the passkey's answer once the keys are made", async () => {
    const given = answer();
    await deriveKeys(given);
    expect([...given].every((byte) => byte === 0)).toBe(true);
  });

  it("differ completely for answers that differ in one bit", async () => {
    const other = answer();
    other[0] = 1;
    const [a, b] = await Promise.all([deriveKeys(answer()), deriveKeys(other)]);
    expect(addressOf(a.seed)).not.toBe(addressOf(b.seed));
  });
});
