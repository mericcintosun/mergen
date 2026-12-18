import { env } from "cloudflare:test";
import { runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { Keypair } from "@stellar/stellar-sdk";
import { bytesToBase64, claimMessage, revokeMessage } from "@mergenpay/core";
import { describe, expect, it } from "vitest";
import { RecordStore } from "./record-store";

// Fictional demo numbers only (+44 7700 900 xxx).

const BASE = "http://attester.test";

function post(path: string, body: unknown): Promise<Response> {
  return exports.default.fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function now(): number {
  return Math.floor(Date.now() / 1000);
}

function signed(kp: Keypair, message: string): string {
  return bytesToBase64(kp.sign(new TextEncoder().encode(message)));
}

type ClaimBody = {
  number: string;
  record: {
    identifier: string;
    owner: string;
    store: string;
    expiresAt: string;
    claimedAt: string;
  };
};

async function claim(kp: Keypair): Promise<ClaimBody> {
  const ts = now();
  const res = await post("/v1/demo/claim", {
    owner: kp.publicKey(),
    ts,
    sig: signed(kp, claimMessage(kp.publicKey(), ts)),
  });
  expect(res.status).toBe(201);
  return res.json();
}

describe("attester", () => {
  // Runs first, before any claim has taken a number from the pool.
  it("answers none for an unclaimed number", async () => {
    const res = await post("/v1/lookup", { number: "+447700900999" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "none" });
  });

  it("answers /health with CORS and no-store", async () => {
    const res = await exports.default.fetch(`${BASE}/health`);
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({
      ok: true,
      service: "attester",
      network: "testnet",
      keyVersion: 0,
      store: "stand-in",
    });
  });

  it("answers OPTIONS with 204", async () => {
    const res = await exports.default.fetch(`${BASE}/v1/lookup`, { method: "OPTIONS" });
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
  });

  it("claim -> lookup found -> revoke -> lookup none", async () => {
    const owner = Keypair.random();
    const { number, record } = await claim(owner);
    expect(number).toMatch(/^\+447700900\d{3}$/);
    expect(number).not.toBe("+447700900100");
    expect(record.owner).toBe(owner.publicKey());
    expect(record.store).toBe("stand-in");
    expect(record.identifier).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(record)).not.toContain(number.slice(1));
    const ttl = Date.parse(record.expiresAt) - Date.parse(record.claimedAt);
    expect(ttl).toBe(7 * 24 * 3600 * 1000);

    const found = await post("/v1/lookup", { number });
    expect(found.status).toBe(200);
    const foundBody = (await found.json()) as { status: string; record: { owner: string } };
    expect(foundBody.status).toBe("found");
    expect(foundBody.record.owner).toBe(owner.publicKey());

    // Same record through the identifier (blind path endpoint).
    const byId = await exports.default.fetch(`${BASE}/v1/records/${record.identifier}`);
    expect(((await byId.json()) as { status: string }).status).toBe("found");

    const ts = now();
    const revoked = await post("/v1/demo/revoke", {
      identifier: record.identifier,
      owner: owner.publicKey(),
      ts,
      sig: signed(owner, revokeMessage(record.identifier, owner.publicKey(), ts)),
    });
    expect(revoked.status).toBe(200);
    expect(await revoked.json()).toMatchObject({ revoked: true, identifier: record.identifier });

    const after = await post("/v1/lookup", { number });
    expect(await after.json()).toEqual({ status: "none" });
  });

  it("gives a person one mark for a number, and the next person another", async () => {
    const stub = env.RECORDS.get(env.RECORDS.idFromName("marks"));
    const id = "cd".repeat(32);
    const [first, second] = [Keypair.random().publicKey(), Keypair.random().publicKey()];
    const day = 86_400_000;
    const { record } = await stub.claim([id], first, 0, day);
    // The same person after the link has ended: the same mark, held since the beginning.
    const again = await stub.claim([id], first, 2 * day, day);
    expect(again.record).toMatchObject({ mark: record!.mark, markSince: 0, ownerSince: 0 });
    const next = await stub.claim([id], second, 4 * day, day);
    expect(next.record).toMatchObject({ owner: second, markSince: 4 * day });
    expect(next.record!.mark).not.toBe(record!.mark);
  });

  it("reads a table that an earlier version made on this machine", async () => {
    const stub = env.RECORDS.get(env.RECORDS.idFromName("older"));
    const id = "ef".repeat(32);
    const owner = Keypair.random().publicKey();
    await runInDurableObject(stub, async (_instance, state) => {
      state.storage.sql.exec("DROP TABLE records");
      state.storage.sql.exec(`CREATE TABLE records (identifier TEXT PRIMARY KEY,
        owner TEXT NOT NULL, source TEXT NOT NULL, claimed_at INTEGER NOT NULL,
        owner_since INTEGER NOT NULL, expires_at INTEGER NOT NULL)`);
      state.storage.sql.exec("INSERT INTO records VALUES (?, ?, 'demo', 1, 1, 9)", id, owner);
      const reopened = new RecordStore(state, env);
      expect(reopened.get(id, 5)).toMatchObject({ status: "found", record: { owner, mark: 0 } });
    });
  });

  it("rejects a bad signature with 401", async () => {
    const owner = Keypair.random();
    const other = Keypair.random();
    const ts = now();
    const res = await post("/v1/demo/claim", {
      owner: owner.publicKey(),
      ts,
      sig: signed(other, claimMessage(owner.publicKey(), ts)),
    });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "bad_signature" });
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
  });

  it("rejects a signature older than 120 s with 401", async () => {
    const owner = Keypair.random();
    const ts = now() - 300;
    const res = await post("/v1/demo/claim", {
      owner: owner.publicKey(),
      ts,
      sig: signed(owner, claimMessage(owner.publicKey(), ts)),
    });
    expect(res.status).toBe(401);
  });

  it("refuses a revoke by someone who does not own the record", async () => {
    const owner = Keypair.random();
    const other = Keypair.random();
    const { record } = await claim(owner);
    const ts = now();
    const res = await post("/v1/demo/revoke", {
      identifier: record.identifier,
      owner: other.publicKey(),
      ts,
      sig: signed(other, revokeMessage(record.identifier, other.publicKey(), ts)),
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "not_owner" });
  });

  it("returns expired after the record's expiry", async () => {
    const owner = Keypair.random();
    const { number, record } = await claim(owner);
    const past = Date.now() - 60_000;
    const stub = env.RECORDS.get(env.RECORDS.idFromName("records"));
    await runInDurableObject(stub, (_instance, state) => {
      state.storage.sql.exec(
        "UPDATE records SET expires_at = ? WHERE identifier = ?",
        past,
        record.identifier,
      );
    });
    const res = await post("/v1/lookup", { number });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      status: "expired",
      expiredAt: new Date(past).toISOString(),
    });
  });

  it("says which numbers it offers: demo numbers, and no real ones without a bot", async () => {
    const res = await exports.default.fetch(`${BASE}/v1/options`);
    expect(await res.json()).toEqual({ demo: true, telegram: false });
  });

  it("validates lookup input", async () => {
    expect((await post("/v1/lookup", { number: "447700900214" })).status).toBe(400);
    expect((await post("/v1/lookup", {})).status).toBe(400);
    const badId = await exports.default.fetch(`${BASE}/v1/records/not-hex`);
    expect(badId.status).toBe(400);
    expect(await badId.json()).toEqual({ error: "invalid_identifier" });
  });

  it("answers 400 for a number that cannot exist, in whatever shape it comes", async () => {
    // Too short for its country, too long for it, and a country code that nobody has.
    for (const number of ["+10000000", "+4477009002", "+4477009002140", "+999123456789"]) {
      const res = await post("/v1/lookup", { number });
      expect(res.status, number).toBe(400);
      expect(await res.json()).toEqual({ error: "invalid_number" });
    }
    // Not written the one way a number is written: spaces, or the digits alone.
    for (const number of ["+44 7700 900214", " +447700900214", "+447700900214 "]) {
      expect((await post("/v1/lookup", { number })).status, number).toBe(400);
    }
  });

  it("serves the seeded sample payee from SEED_OWNER, for 90 days from SEED_AT", async () => {
    const res = await post("/v1/lookup", { number: "+447700900100" });
    const body = (await res.json()) as {
      status: string;
      record: { owner: string; claimedAt: string; expiresAt: string };
    };
    expect(body.status).toBe("found");
    expect(body.record.owner).toBe(env.SEED_OWNER);
    expect(body.record.claimedAt).toBe(env.SEED_AT);
    expect(Date.parse(body.record.expiresAt) - Date.parse(env.SEED_AT)).toBe(90 * 24 * 3600 * 1000);
  });

  it("answers 404 with CORS for an unknown path", async () => {
    const res = await exports.default.fetch(`${BASE}/nope`);
    expect(res.status).toBe(404);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});
