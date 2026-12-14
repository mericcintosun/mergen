import { env } from "cloudflare:test";
import { Address, Keypair, StrKey, inspectAuthEntry, xdr } from "@stellar/stellar-sdk";
import { identifierForNumber, TEST_KEY } from "@mergen/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import app from "./app";
import { chainOf } from "./chain";

// Records on Stellar: the service signs vouchers and reads the directory contract. The network
// is faked here; scripts/chain-proof.mjs runs the same paths against Stellar testnet.
// Fictional demo numbers only (+44 7700 900 xxx).

const BASE = "http://attester.test";
const RPC_URL = "https://rpc.test";
const CONTRACT = StrKey.encodeContract(new Uint8Array(32).fill(7));
const LEDGER = 5000;
const NOT_FOUND = { error: "HostError: Error(Contract, #100)" };
const EXPIRED = { error: "HostError: Error(Contract, #101)" };

const attester = Keypair.random();
const owner = Keypair.random();

const onStellar: Env = {
  ...env,
  DIRECTORY_CONTRACT_ID: CONTRACT,
  ATTESTER_SECRET: attester.secret(),
  RPC_URL,
  AUTH_V2: "true",
};

type RpcCall = { method: string; body: string };

/** A fake Stellar RPC. `simulate` answers the simulated calls in order; the last one repeats. */
function fakeRpc(simulate: unknown[], opts: { down?: boolean } = {}) {
  const calls: RpcCall[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    expect(String(input)).toBe(RPC_URL);
    const body = String(init?.body);
    const method = (JSON.parse(body) as { method: string }).method;
    calls.push({ method, body });
    if (opts.down) return new Response("down", { status: 502 });

    const simulated = calls.filter((c) => c.method === "simulateTransaction").length;
    const result =
      method === "getLatestLedger"
        ? { sequence: LEDGER }
        : simulate[Math.min(simulated, simulate.length) - 1];
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });
  return {
    calls,
    simulated: () => calls.filter((c) => c.method === "simulateTransaction").length,
  };
}

function symbolEntry(key: string, val: xdr.ScVal): xdr.ScMapEntry {
  return new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val });
}

const u64 = (n: number) => xdr.ScVal.scvU64(BigInt(n));

/** A `Record` as the contract stores it (struct fields are a map sorted by name). */
function recordVal(recordOwner: string, expiresAt: number): xdr.ScVal {
  return xdr.ScVal.scvMap([
    symbolEntry("discoverable", xdr.ScVal.scvBool(true)),
    symbolEntry("expires_at", u64(expiresAt)),
    symbolEntry("key_version", xdr.ScVal.scvU32(0)),
    symbolEntry("muxed_id", xdr.ScVal.scvVoid()),
    symbolEntry("owner", new Address(recordOwner).toScVal()),
    symbolEntry("owner_since", u64(1_799_000_000)),
    symbolEntry("verified_at", u64(1_799_500_000)),
  ]);
}

/** A found record, as `resolve` returns it. */
function found(recordOwner: string, expiresAt = 1_800_000_000) {
  const value = xdr.ScVal.scvMap([
    symbolEntry("attester", new Address(attester.publicKey()).toScVal()),
    symbolEntry("record", recordVal(recordOwner, expiresAt)),
  ]);
  return { results: [{ xdr: value.toXdr("base64") }] };
}

function call(path: string, body?: unknown, bindings: Env = onStellar): Promise<Response> {
  const init =
    body === undefined
      ? undefined
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        };
  return Promise.resolve(app.fetch(new Request(`${BASE}${path}`, init), bindings));
}

type Voucher = {
  contractId: string;
  attester: string;
  identifier: string;
  owner: string;
  expiresAt: number;
  issuedAt: number;
  authEntry: string;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("chainOf", () => {
  it("is off unless both the contract and the key are set and well formed", () => {
    expect(chainOf({ ...onStellar, DIRECTORY_CONTRACT_ID: "" })).toBeNull();
    expect(chainOf({ ...onStellar, ATTESTER_SECRET: "" })).toBeNull();
    expect(chainOf({ ...onStellar, DIRECTORY_CONTRACT_ID: "not-a-contract" })).toBeNull();
    expect(chainOf({ ...onStellar, ATTESTER_SECRET: attester.publicKey() })).toBeNull();
    expect(chainOf(onStellar)).toMatchObject({
      contractId: CONTRACT,
      attester: attester.publicKey(),
      rpcUrl: RPC_URL,
      addressBound: true,
    });
    expect(chainOf({ ...onStellar, AUTH_V2: "false" })?.addressBound).toBe(false);
  });
});

describe("attester with records on Stellar", () => {
  it("reports the contract and its own address on /health, never the key", async () => {
    const res = await call("/health");
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({
      ok: true,
      service: "attester",
      store: "stellar",
      contractId: CONTRACT,
      attester: attester.publicKey(),
    });
    expect(text).not.toContain(attester.secret());
  });

  it("signs a voucher for one free demo number and one owner", async () => {
    const rpc = fakeRpc([NOT_FOUND]);
    const before = Math.floor(Date.now() / 1000);
    const res = await call("/v1/demo/voucher", { owner: owner.publicKey() });
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("no-store");

    const text = await res.text();
    expect(text).not.toContain(attester.secret());
    const { number, voucher } = JSON.parse(text) as { number: string; voucher: Voucher };
    expect(number).toMatch(/^\+447700900\d{3}$/);
    expect(number).not.toBe("+447700900100");

    expect(voucher).toMatchObject({
      contractId: CONTRACT,
      attester: attester.publicKey(),
      owner: owner.publicKey(),
      identifier: identifierForNumber(
        number,
        TEST_KEY.secretKey,
        TEST_KEY.keyVersion,
        "bls-test-key",
      ),
    });
    expect(voucher.issuedAt).toBeGreaterThanOrEqual(before);
    expect(voucher.expiresAt - voucher.issuedAt).toBe(24 * 3600);

    // The signature is the attester's, bound to its address, and stops working after 60 ledgers.
    const entry = inspectAuthEntry(
      xdr.SorobanAuthorizationEntry.fromXDR(voucher.authEntry, "base64"),
    );
    expect(entry.address).toBe(attester.publicKey());
    expect(entry.signed).toBe(true);
    expect(entry.signatureExpirationLedger).toBe(LEDGER + 60);

    // One read to check the number is free, one for the current ledger. No number leaves in a URL.
    expect(rpc.calls.map((c) => c.method)).toEqual(["simulateTransaction", "getLatestLedger"]);
    expect(rpc.calls.every((c) => !c.body.includes(number.slice(1)))).toBe(true);
  });

  it("skips demo numbers that are already linked", async () => {
    const rpc = fakeRpc([found(Keypair.random().publicKey()), NOT_FOUND]);
    const res = await call("/v1/demo/voucher", { owner: owner.publicKey() });
    expect(res.status).toBe(201);
    // One number first; when that one is taken, seven more at once.
    expect(rpc.simulated()).toBe(1 + 7);
  });

  it("still finds the one free number among many taken ones", async () => {
    const taken = found(Keypair.random().publicKey());
    const rpc = fakeRpc([...Array(30).fill(taken), NOT_FOUND, taken]);
    const res = await call("/v1/demo/voucher", { owner: owner.publicKey() });
    expect(res.status).toBe(201);
    expect(rpc.simulated()).toBe(1 + 7 + 16 + 24);
  });

  it("treats an expired record as a free number", async () => {
    const rpc = fakeRpc([
      EXPIRED,
      { results: [{ xdr: recordVal(owner.publicKey(), 1_700_000_000).toXdr("base64") }] },
    ]);
    const res = await call("/v1/demo/voucher", { owner: owner.publicKey() });
    expect(res.status).toBe(201);
    expect(rpc.simulated()).toBe(2);
  });

  it("answers 409 when every number it tried is taken", async () => {
    const rpc = fakeRpc([found(Keypair.random().publicKey())]);
    const res = await call("/v1/demo/voucher", { owner: owner.publicKey() });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "pool_exhausted" });
    expect(rpc.simulated()).toBe(48);
    expect(rpc.calls.some((c) => c.method === "getLatestLedger")).toBe(false);
  });

  it("answers 503 and signs nothing when Stellar cannot be reached", async () => {
    fakeRpc([], { down: true });
    const res = await call("/v1/demo/voucher", { owner: owner.publicKey() });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "unavailable", status: "unavailable" });
  });

  it("gives one owner a few numbers an hour, from whatever address it asks", async () => {
    fakeRpc([NOT_FOUND]);
    const busy = Keypair.random().publicKey();
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) {
      const request = new Request(`${BASE}/v1/demo/voucher`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "cf-connecting-ip": `198.51.100.${i}` },
        body: JSON.stringify({ owner: busy }),
      });
      statuses.push((await app.fetch(request, onStellar)).status);
    }
    expect(statuses).toEqual([...Array(10).fill(201), 429, 429]);
  });

  it("refuses a voucher request without a valid owner address", async () => {
    expect((await call("/v1/demo/voucher", { owner: "not-an-address" })).status).toBe(400);
    expect((await call("/v1/demo/voucher", {})).status).toBe(400);
  });

  it("looks a number up in the contract", async () => {
    const rpc = fakeRpc([found(owner.publicKey())]);
    const number = "+447700900214";
    const res = await call("/v1/lookup", { number });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      status: "found",
      record: {
        identifier: identifierForNumber(
          number,
          TEST_KEY.secretKey,
          TEST_KEY.keyVersion,
          "bls-test-key",
        ),
        owner: owner.publicKey(),
        source: "demo",
        claimedAt: new Date(1_799_500_000_000).toISOString(),
        ownerSince: new Date(1_799_000_000_000).toISOString(),
        expiresAt: new Date(1_800_000_000_000).toISOString(),
        store: "stellar",
        identifierMode: "bls-test-key",
      },
    });
    expect(rpc.calls).toHaveLength(1);
    expect(rpc.calls[0]!.body).not.toContain(number.slice(1));
  });

  it("answers none, expired and unavailable from the contract's answer", async () => {
    fakeRpc([NOT_FOUND]);
    expect(await (await call("/v1/lookup", { number: "+447700900214" })).json()).toEqual({
      status: "none",
    });

    fakeRpc([
      EXPIRED,
      { results: [{ xdr: recordVal(owner.publicKey(), 1_700_000_123).toXdr("base64") }] },
    ]);
    const identifier = "ab".repeat(32);
    expect(await (await call(`/v1/records/${identifier}`)).json()).toEqual({
      status: "expired",
      expiredAt: new Date(1_700_000_123_000).toISOString(),
    });

    fakeRpc([], { down: true });
    const down = await call(`/v1/records/${identifier}`);
    expect(down.status).toBe(503);
    expect(await down.json()).toEqual({ error: "unavailable", status: "unavailable" });
  });

  it("turns the stand-in claim and revoke off", async () => {
    const claim = await call("/v1/demo/claim", { owner: owner.publicKey(), ts: 1, sig: "x" });
    expect(claim.status).toBe(404);
    const revoke = await call("/v1/demo/revoke", {
      identifier: "ab".repeat(32),
      owner: owner.publicKey(),
      ts: 1,
      sig: "x",
    });
    expect(revoke.status).toBe(404);
  });
});

describe("attester with the stand-in store", () => {
  it("has no voucher endpoint", async () => {
    const res = await call("/v1/demo/voucher", { owner: owner.publicKey() }, env);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  });
});
