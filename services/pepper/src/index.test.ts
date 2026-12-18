import { exports } from "cloudflare:workers";
import {
  blind,
  bytesToHex,
  derivePepper,
  deriveIdentifier,
  hexToBytes,
  identifierForNumber,
  TEST_KEY,
  unblindAndVerify,
} from "@mergenpay/core";
import { describe, expect, it } from "vitest";

const BASE = "http://pepper.test";
// Fictional demo number (+44 7700 900 xxx).
const NUMBER = "+447700900214";

function evaluate(body: unknown): Promise<Response> {
  return exports.default.fetch(`${BASE}/v1/evaluate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("pepper", () => {
  it("answers /health", async () => {
    const res = await exports.default.fetch(`${BASE}/health`);
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({
      ok: true,
      service: "pepper",
      keyVersion: 0,
      publicKey: TEST_KEY.publicKeyHex,
      testKey: true,
    });
  });

  it("publishes the test key", async () => {
    const res = await exports.default.fetch(`${BASE}/v1/key`);
    const body = (await res.json()) as { keyVersion: number; publicKey: string; testKey: boolean };
    expect(body).toEqual({ keyVersion: 0, publicKey: TEST_KEY.publicKeyHex, testKey: true });
    expect(body.publicKey).toHaveLength(192);
  });

  it("evaluates a blinded point; the client gets the server-side identifier", async () => {
    const { blinded, r } = blind(NUMBER);
    const res = await evaluate({ keyVersion: 0, blinded: bytesToHex(blinded) });
    expect(res.status).toBe(200);
    const { evaluated } = (await res.json()) as { evaluated: string };
    expect(evaluated).toMatch(/^[0-9a-f]{96}$/);
    const S = unblindAndVerify(hexToBytes(evaluated), r, blinded, TEST_KEY.publicKey);
    const id = deriveIdentifier(derivePepper(S, 0), 0);
    expect(id).toBe(identifierForNumber(NUMBER, TEST_KEY.secretKey, 0));
  });

  it("rejects bad points with 400 bad_point", async () => {
    const identity = "c0" + "00".repeat(47); // compressed point at infinity
    const offCurve = "8" + "1".repeat(95);
    for (const blinded of [identity, offCurve, "zz", "", "00".repeat(48), "ab".repeat(49)]) {
      const res = await evaluate({ keyVersion: 0, blinded });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "bad_point" });
      expect(res.headers.get("access-control-allow-origin")).toBe("*");
    }
  });

  it("rejects a wrong key version", async () => {
    const { blinded } = blind(NUMBER);
    const res = await evaluate({ keyVersion: 7, blinded: bytesToHex(blinded) });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "bad_key_version" });
  });

  it("answers OPTIONS with 204", async () => {
    const res = await exports.default.fetch(`${BASE}/v1/evaluate`, { method: "OPTIONS" });
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
  });
});

describe("how often one caller may ask", () => {
  const ask = (ip: string) =>
    exports.default.fetch(`${BASE}/v1/evaluate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "cf-connecting-ip": ip },
      body: JSON.stringify({ keyVersion: 0, blinded: "00".repeat(48) }),
    });

  it("counts a whole IPv6 network as one caller, and says how long to wait", async () => {
    // The points are no points, so nothing is worked out here: the count comes first.
    for (let i = 0; i < 60; i++) expect((await ask(`2001:db8:1:2::${i}`)).status).toBe(400);
    const refused = await ask("2001:db8:1:2:ffff::1");
    expect(refused.status).toBe(429);
    const { error, retryAfter } = (await refused.json()) as { error: string; retryAfter: number };
    expect(error).toBe("rate_limited");
    expect(retryAfter).toBeGreaterThan(0);
    expect((await ask("2001:db8:1:3::1")).status).toBe(400);
  });
});
