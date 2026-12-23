import { env } from "cloudflare:test";
import { Keypair, StrKey, inspectAuthEntry, xdr } from "@stellar/stellar-sdk";
import { identifierForNumber, TEST_KEY } from "@mergenpay/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import app from "./app";
import { chainOf } from "./chain";
import {
  EXPIRED,
  LEDGER,
  MARK,
  MARK_SINCE,
  NOT_FOUND,
  fakeRpcs,
  found as foundBy,
  recordVal,
} from "./fake-rpc";

// Records on Stellar: the service signs vouchers and reads the directory contract. The network
// is faked here; scripts/chain-proof.mjs runs the same paths against Stellar testnet.
// Fictional demo numbers only (+44 7700 900 xxx).

const BASE = "http://attester.test";
const RPC_URL = "https://rpc.test";
const CONTRACT = StrKey.encodeContract(new Uint8Array(32).fill(7));

const attester = Keypair.random();
const owner = Keypair.random();
/** A wallet that is a contract of its own: it has an address (C...) and no key. */
const smart = StrKey.encodeContract(new Uint8Array(32).fill(9));

const onStellar: Env = {
  ...env,
  DIRECTORY_CONTRACT_ID: CONTRACT,
  ATTESTER_SECRET: attester.secret(),
  RPC_URL,
  AUTH_V2: "true",
};

/** One fake RPC. `simulate` answers the simulated calls in order; the last one repeats. */
const fakeRpc = (simulate: unknown[], opts: { down?: boolean } = {}) =>
  fakeRpcs({ [RPC_URL]: { simulate, fails: opts.down ? "down" : undefined } });

const found = (recordOwner: string) => foundBy(attester.publicKey(), recordOwner);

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
      network: "testnet",
      keyVersion: 0,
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
    expect(voucher.expiresAt - voucher.issuedAt).toBe(7 * 24 * 3600);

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

  it("gives back the number somebody asks for by name, when it is free", async () => {
    const number = "+447700900321";
    const ask = (wanted: unknown) =>
      call("/v1/demo/voucher", { owner: owner.publicKey(), number: wanted });

    for (const free of [NOT_FOUND, EXPIRED]) {
      const rpc = fakeRpc([
        free,
        { results: [{ xdr: recordVal(owner.publicKey(), 1_700_000_000).toXdr("base64") }] },
      ]);
      const res = await ask(number);
      expect(res.status).toBe(201);
      expect(((await res.json()) as { number: string }).number).toBe(number);
      expect(rpc.calls.every((c) => !c.body.includes(number.slice(1)))).toBe(true);
    }

    // Somebody else has it: nothing is signed. Their own: the link is renewed.
    const taken = fakeRpc([found(Keypair.random().publicKey())]);
    const refused = await ask(number);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: "taken" });
    expect(taken.calls.some((c) => c.method === "getLatestLedger")).toBe(false);
    fakeRpc([found(owner.publicKey())]);
    expect((await ask(number)).status).toBe(201);
  });

  it("gives back demo numbers only, and never the sample", async () => {
    const rpc = fakeRpc([NOT_FOUND]);
    for (const number of ["+447700900100", "+447700901000", "+12025550123", "447700900321", ""]) {
      const res = await call("/v1/demo/voucher", { owner: owner.publicKey(), number });
      expect(res.status, number).toBe(400);
      expect(await res.json()).toEqual({ error: "not_a_demo_number" });
    }
    expect(rpc.calls).toHaveLength(0);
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

  it("gives one client 30 numbers an hour, or as many as the host says", async () => {
    fakeRpc([NOT_FOUND]);
    const ask = async (perHour: string, times: number, client: string) => {
      const statuses: number[] = [];
      for (let i = 0; i < times; i++) {
        const request = new Request(`${BASE}/v1/demo/voucher`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "cf-connecting-ip": client },
          body: JSON.stringify({ owner: Keypair.random().publicKey() }),
        });
        const host = { ...onStellar, DEMO_NUMBERS_PER_HOUR: perHour };
        statuses.push((await app.fetch(request, host)).status);
      }
      return statuses;
    };
    expect(await ask("3", 4, "203.0.113.31")).toEqual([201, 201, 201, 429]);
    expect(await ask("30", 31, "203.0.113.32")).toEqual([...Array(30).fill(201), 429]);
    // What is not a count gives nobody more than 30: the same limit as before, still used up.
    for (const wrong of ["", "0", "-1", "many", "1e9", "99999"]) {
      expect(await ask(wrong, 1, "203.0.113.32"), `"${wrong}"`).toEqual([429]);
    }
  });

  it("refuses a voucher request without a valid owner address", async () => {
    expect((await call("/v1/demo/voucher", { owner: "not-an-address" })).status).toBe(400);
    expect((await call("/v1/demo/voucher", {})).status).toBe(400);
  });

  it("vouches for a wallet that is a contract, which cannot be given test money here", async () => {
    fakeRpc([NOT_FOUND]);
    const res = await call("/v1/demo/voucher", { owner: smart });
    expect(res.status).toBe(201);
    const { voucher } = (await res.json()) as { voucher: Voucher };
    expect(voucher.owner).toBe(smart);
    // What the attester signed names the same wallet, not only the answer around it.
    const signed = xdr.SorobanAuthorizationEntry.fromXDR(voucher.authEntry, "base64");
    expect(JSON.stringify(signed.toJson())).toContain(smart);
    expect((await call("/v1/dev/fund", { address: smart })).status).toBe(400);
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
        attester: attester.publicKey(),
        source: "demo",
        claimedAt: new Date(1_799_500_000_000).toISOString(),
        ownerSince: new Date(1_799_000_000_000).toISOString(),
        // What Stellar drew for this person, which apps show as three pictures.
        mark: MARK,
        markSince: new Date(MARK_SINCE * 1000).toISOString(),
        expiresAt: new Date(1_800_000_000_000).toISOString(),
        store: "stellar",
        identifierMode: "bls-test-key",
      },
    });
    expect(rpc.calls).toHaveLength(1);
    expect(rpc.calls[0]!.body).not.toContain(number.slice(1));
  });

  it("finds a customer inside a shared account only for who can pay one", async () => {
    const exchange = Keypair.random().publicKey();
    const inside = foundBy(attester.publicKey(), exchange, { customer: 2n ** 64n - 1n });
    const number = "+447700900214";
    const rpc = fakeRpc([inside]);
    expect(await (await call("/v1/lookup", { number })).json()).toEqual({ status: "none" });
    expect(rpc.simulated()).toBe(1);
    expect(await (await call("/v1/lookup", { number, shared: true })).json()).toEqual({
      status: "found",
      record: {
        owner: exchange,
        attester: attester.publicKey(),
        muxedId: "18446744073709551615",
      },
    });

    // Everybody else is found at the first question, and a number that nobody has is nobody's.
    const usual = fakeRpc([found(owner.publicKey())]);
    const hit = await (await call("/v1/lookup", { number, shared: true })).json();
    expect(hit).toMatchObject({ record: { owner: owner.publicKey() } });
    expect(usual.simulated()).toBe(1);
    fakeRpc([NOT_FOUND]);
    expect(await (await call("/v1/lookup", { number, shared: true })).json()).toEqual({
      status: "none",
    });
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
