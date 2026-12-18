import {
  blind,
  bytesToHex,
  derivePepper,
  deriveIdentifier,
  hexToBytes,
  identifierForNumber,
  lookupKeyFromHex,
  newLookupSecret,
  publicKeyHex,
  TEST_KEY,
  unblindAndVerify,
  VerificationError,
} from "@mergenpay/core";
import { describe, expect, it } from "vitest";
import app, { type PepperEnv } from "./app";

// A host with a lookup key of its own, as on the main network. Fictional numbers only
// (+44 7700 900 xxx).

const BASE = "http://pepper.test";
const NUMBER = "+447700900900";
const secret = newLookupSecret();
const key = lookupKeyFromHex(secret, 1);
const own: PepperEnv = {
  MERGEN_NETWORK: "mainnet",
  LOOKUP_SECRET: secret,
  LOOKUP_KEY_VERSION: "1",
};

const get = (path: string, env: PepperEnv) => app.fetch(new Request(`${BASE}${path}`), env);
const evaluate = (body: unknown, env: PepperEnv) =>
  app.fetch(
    new Request(`${BASE}/v1/evaluate`, { method: "POST", body: JSON.stringify(body) }),
    env,
  );

describe("a lookup key of the host's own", () => {
  it("is published by its public half, and is not called a test key", async () => {
    const publicPart = { keyVersion: 1, publicKey: publicKeyHex(key), testKey: false };
    const answer = await (await get("/v1/key", own)).text();
    expect(JSON.parse(answer)).toEqual(publicPart);
    const health = await (await get("/health", own)).text();
    expect(JSON.parse(health)).toEqual({ ok: true, service: "pepper", ...publicPart });
    for (const text of [answer, health]) expect(text).not.toContain(secret);
  });

  it("evaluates a blinded point that checks against it, and not against the test key", async () => {
    const { blinded, r } = blind(NUMBER);
    const res = await evaluate({ keyVersion: 1, blinded: bytesToHex(blinded) }, own);
    expect(res.status).toBe(200);
    const Z = hexToBytes(((await res.json()) as { evaluated: string }).evaluated);
    const S = unblindAndVerify(Z, r, blinded, key.publicKey);
    expect(deriveIdentifier(derivePepper(S, 1), 1)).toBe(
      identifierForNumber(NUMBER, key.secretKey, 1, "bls"),
    );
    expect(() => unblindAndVerify(Z, r, blinded, TEST_KEY.publicKey)).toThrow(VerificationError);
  });

  it("answers only for its own version: the test key's version is refused", async () => {
    const blinded = bytesToHex(blind(NUMBER).blinded);
    const res = await evaluate({ keyVersion: 0, blinded }, own);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "bad_key_version" });
  });

  it("answers 503 instead of falling back to the test key", async () => {
    const blinded = bytesToHex(blind(NUMBER).blinded);
    const broken: PepperEnv[] = [
      { MERGEN_NETWORK: "mainnet" },
      { ...own, LOOKUP_SECRET: "not a secret" },
      { ...own, LOOKUP_KEY_VERSION: "0" },
      { ...own, LOOKUP_KEY_VERSION: undefined },
      // Also on the test network: a key that was set and is broken is not replaced in silence.
      { LOOKUP_SECRET: "not a secret", LOOKUP_KEY_VERSION: "1" },
    ];
    for (const env of broken) {
      expect((await get("/health", env)).status).toBe(503);
      expect((await get("/v1/key", env)).status).toBe(503);
      const res = await evaluate({ keyVersion: 0, blinded }, env);
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: "unavailable" });
    }
  });

  it("can be used on the test network too", async () => {
    const env = { LOOKUP_SECRET: secret, LOOKUP_KEY_VERSION: "7" };
    expect(await (await get("/v1/key", env)).json()).toMatchObject({
      keyVersion: 7,
      testKey: false,
    });
  });
});
