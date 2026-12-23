import { Address, Keypair, xdr } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createGateway, type HostedVars } from "./gateway";
import { deploymentFiles, SANDBOX } from "./test-deployments";

// The three services behind one handler, as the hosted deployment runs them. The Stellar
// network is faked here; the deployment itself is checked against Stellar testnet.
// Fictional demo numbers only (+44 7700 900 xxx).

const ORIGIN = "https://mergen.test";
const DOMAIN = "mergen.test";
const RPC_URL = "https://rpc.test";
const NUMBER = "+447700900100";
const LEDGER = 5000;
const NOT_FOUND = { error: "HostError: Error(Contract, #100)" };
const UNIFORM_404 = JSON.stringify({ detail: "not found" });

const attester = Keypair.random();
const owner = Keypair.random().publicKey();

const vars: HostedVars = { ATTESTER_SECRET: attester.secret(), RPC_URL };
const gateway = createGateway(vars, deploymentFiles);

/** A fake Stellar RPC. Every simulated call gets `simulated`; nothing else may be fetched. */
function fakeRpc(simulated: unknown, opts: { down?: boolean } = {}) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    expect(String(input)).toBe(RPC_URL);
    const method = (JSON.parse(String(init?.body)) as { method: string }).method;
    calls.push(method);
    if (opts.down) return new Response("down", { status: 502 });
    const result = method === "getLatestLedger" ? { sequence: LEDGER } : simulated;
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });
  return calls;
}

function symbolEntry(key: string, val: xdr.ScVal): xdr.ScMapEntry {
  return new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val });
}

const u64 = (n: number) => xdr.ScVal.scvU64(BigInt(n));

/** A live record for `recordOwner`, as the directory contract's `resolve` returns it. */
function found(recordOwner: string, customer?: bigint) {
  const record = xdr.ScVal.scvMap([
    symbolEntry("discoverable", xdr.ScVal.scvBool(true)),
    symbolEntry("expires_at", u64(1_800_000_000)),
    symbolEntry("key_version", xdr.ScVal.scvU32(0)),
    symbolEntry("mark", xdr.ScVal.scvU32(2_864_434_397)),
    symbolEntry("mark_since", u64(1_798_000_000)),
    symbolEntry("muxed_id", customer ? xdr.ScVal.scvU64(customer) : xdr.ScVal.scvVoid()),
    symbolEntry("owner", new Address(recordOwner).toScVal()),
    symbolEntry("owner_since", u64(1_799_000_000)),
    symbolEntry("verified_at", u64(1_799_500_000)),
  ]);
  const value = xdr.ScVal.scvMap([
    symbolEntry("attester", new Address(attester.publicKey()).toScVal()),
    symbolEntry("record", record),
  ]);
  return { results: [{ xdr: value.toXdr("base64") }] };
}

function get(path: string, headers: Record<string, string> = {}, base = ORIGIN) {
  return gateway(new Request(`${base}${path}`, { headers }));
}

function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return gateway(
    new Request(`${ORIGIN}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
  );
}

function expectOpenAndUncached(res: Response): void {
  expect(res.headers.get("access-control-allow-origin")).toBe("*");
  expect(res.headers.get("cache-control")).toBe("no-store");
}

async function expectUniform404(res: Response): Promise<void> {
  expect(res.status).toBe(404);
  expectOpenAndUncached(res);
  expect(await res.text()).toBe(UNIFORM_404);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("number service", () => {
  it("reports the sandbox's contract on /health, never the key", async () => {
    const res = await get("/svc/attester/health");
    expect(res.status).toBe(200);
    expectOpenAndUncached(res);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({
      ok: true,
      service: "attester",
      network: "testnet",
      keyVersion: 0,
      store: "stellar",
      contractId: SANDBOX.directory,
      attester: attester.publicKey(),
      telegram: SANDBOX.telegram.contractId,
    });
    expect(text).not.toContain(attester.secret());
  });

  it("signs a voucher for an owner", async () => {
    const calls = fakeRpc(NOT_FOUND);
    const res = await post("/svc/attester/v1/demo/voucher", { owner });
    expect(res.status).toBe(201);
    const { number, voucher } = (await res.json()) as {
      number: string;
      voucher: { contractId: string; attester: string; owner: string };
    };
    expect(number).toMatch(/^\+447700900\d{3}$/);
    expect(voucher).toMatchObject({
      contractId: SANDBOX.directory,
      attester: attester.publicKey(),
      owner,
    });
    expect(calls).toEqual(["simulateTransaction", "getLatestLedger"]);
  });

  it("looks a number up in the contract", async () => {
    fakeRpc(found(owner));
    const res = await post("/svc/attester/v1/lookup", { number: NUMBER });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "found", record: { owner } });
  });

  it("has no stand-in store here: the claim path of that store is a 404", async () => {
    const res = await post("/svc/attester/v1/demo/claim", { owner, ts: 1, sig: "x" });
    expect(res.status).toBe(404);
  });

  it("answers 503 on every path without the key, and the other services still answer", async () => {
    const keyless = createGateway({ RPC_URL }, deploymentFiles);
    for (const path of ["/svc/attester/health", "/svc/attester/v1/records/" + "0".repeat(64)]) {
      const res = await keyless(new Request(`${ORIGIN}${path}`));
      expect(res.status).toBe(503);
      expectOpenAndUncached(res);
      expect(await res.json()).toEqual({ error: "unavailable", status: "unavailable" });
    }
    expect((await keyless(new Request(`${ORIGIN}/svc/pepper/health`))).status).toBe(200);

    // The wallet address service cannot answer either, and says so.
    const lookup = await keyless(
      new Request(`${ORIGIN}/address?q=%2B447700900100*${DOMAIN}&type=name`),
    );
    expect(lookup.status).toBe(503);
    expect(await lookup.json()).toEqual({ detail: "unavailable" });
  });
});

describe("blind lookup service", () => {
  it("answers under /svc/pepper", async () => {
    const health = await get("/svc/pepper/health");
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({ ok: true, service: "pepper" });

    const key = await get("/svc/pepper/v1/key");
    expect(key.status).toBe(200);
    expectOpenAndUncached(key);
    expect(await key.json()).toMatchObject({ testKey: true });
  });

  it("keys its limit on the IP the host reports, not on what a client sends", async () => {
    // The compressed generator of G1: a well-formed point.
    const blinded =
      "97f1d3a73197d7942695638c4fa9ac0fc3688c4f9774b905a14e3a3f171bac58" +
      "6c55e83ff97a1aeffb3af00adb22c6bb";
    const ask = (n: number, realIp: string) =>
      post(
        "/svc/pepper/v1/evaluate",
        { keyVersion: 0, blinded },
        { "x-real-ip": realIp, "cf-connecting-ip": `198.51.100.${n % 250}` },
      );

    for (let n = 0; n < 60; n += 1) expect((await ask(n, "203.0.113.7")).status).toBe(200);
    // The 61st call in a minute from the same IP, whatever CF-Connecting-IP claims.
    const limited = await ask(60, "203.0.113.7");
    expect(limited.status).toBe(429);
    // Another client is not affected.
    expect((await ask(61, "203.0.113.8")).status).toBe(200);
  });
});

describe("wallet address service", () => {
  it("names the domain the request came to in stellar.toml", async () => {
    const res = await get("/.well-known/stellar.toml");
    expect(res.status).toBe(200);
    expectOpenAndUncached(res);
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    const body = await res.text();
    expect(body).toContain(`FEDERATION_SERVER="${ORIGIN}/address"`);
    expect(body).toContain('NETWORK_PASSPHRASE="Test SDF Network ; September 2015"');
  });

  it("reads that domain from the host's forwarded headers when it sets them", async () => {
    const res = await get(
      "/.well-known/stellar.toml",
      { "x-forwarded-host": "Mergen.Example", "x-forwarded-proto": "https" },
      "http://127.0.0.1:3000",
    );
    expect(await res.text()).toContain('FEDERATION_SERVER="https://mergen.example/address"');
  });

  it("can be pinned to one domain", async () => {
    const pinned = createGateway(
      { ...vars, FEDERATION_DOMAIN: "pay.example", PUBLIC_ORIGIN: "https://pay.example" },
      deploymentFiles,
    );
    fakeRpc(found(owner));
    const toml = await pinned(new Request(`${ORIGIN}/.well-known/stellar.toml`));
    expect(await toml.text()).toContain('FEDERATION_SERVER="https://pay.example/address"');
    const hit = await pinned(
      new Request(`${ORIGIN}/address?q=%2B447700900100*pay.example&type=name`),
    );
    expect(hit.status).toBe(200);
    await expectUniform404(
      await pinned(new Request(`${ORIGIN}/address?q=%2B447700900100*${DOMAIN}&type=name`)),
    );
  });

  it("takes a pinned domain that arrives with a space or a line end around it", async () => {
    const pinned = createGateway(
      { ...vars, FEDERATION_DOMAIN: " pay.example\n", PUBLIC_ORIGIN: "https://pay.example\n" },
      deploymentFiles,
    );
    fakeRpc(found(owner));
    const toml = await pinned(new Request(`${ORIGIN}/.well-known/stellar.toml`));
    expect((await toml.text()).split("\n")[0]).toBe(
      'FEDERATION_SERVER="https://pay.example/address"',
    );
    const hit = await pinned(
      new Request(`${ORIGIN}/address?q=%2B447700900100*pay.example&type=name`),
    );
    expect(hit.status).toBe(200);
    expect(await hit.json()).toMatchObject({ stellar_address: `${NUMBER}*pay.example` });
  });

  it("answers a wallet's lookup (SEP-0002) from the contract, with no network hop between", async () => {
    const calls = fakeRpc(found(owner));
    const res = await get(`/address?q=%2B447700900100*${DOMAIN}&type=name`);
    expect(res.status).toBe(200);
    expectOpenAndUncached(res);
    expect(await res.json()).toEqual({
      stellar_address: `${NUMBER}*${DOMAIN}`,
      account_id: owner,
      memo_type: "text",
      memo: "TESTNET",
    });
    // The fake refuses any URL but the RPC's, so the number service was asked in-process.
    expect(calls).toEqual(["simulateTransaction"]);
  });

  it("gives a wallet the customer's memo when a number leads into a shared account", async () => {
    fakeRpc(found(owner, 4_150_000n));
    const res = await get(`/address?q=%2B447700900100*${DOMAIN}&type=name`);
    expect(await res.json()).toEqual({
      stellar_address: `${NUMBER}*${DOMAIN}`,
      account_id: owner,
      memo_type: "id",
      memo: "4150000",
    });
    // An app that asks the number service itself is told that there is nobody to pay plainly.
    const app = await post("/svc/attester/v1/lookup", { number: NUMBER });
    expect(await app.json()).toEqual({ status: "none" });
  });

  it("answers the same question in a POST body, at both paths", async () => {
    fakeRpc(found(owner));
    const viaGet = await (await get(`/address?q=%2B447700900100*${DOMAIN}&type=name`)).text();
    for (const path of ["/address", "/svc/wallets/address"]) {
      const res = await post(path, { q: `${NUMBER}*${DOMAIN}`, type: "name" });
      expect(res.status).toBe(200);
      expectOpenAndUncached(res);
      expect(await res.text()).toBe(viaGet);
    }
  });

  it("serves the same lookup under /svc/wallets", async () => {
    fakeRpc(found(owner));
    const res = await get(`/svc/wallets/address?q=%2B447700900100*${DOMAIN}&type=name`);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { account_id: string }).account_id).toBe(owner);
    expect((await get("/svc/wallets/health")).status).toBe(200);
  });

  it("says in a POST body, at both paths, that a number with no record is not linked", async () => {
    fakeRpc(NOT_FOUND);
    for (const path of ["/address", "/svc/wallets/address"]) {
      const res = await post(path, { q: `${NUMBER}*${DOMAIN}`, type: "name" });
      expect(res.status).toBe(200);
      expectOpenAndUncached(res);
      expect(await res.text()).toBe(JSON.stringify({ linked: false }));
    }
  });

  it("gives every other miss the byte-identical 404 with CORS", async () => {
    fakeRpc(NOT_FOUND);
    const misses = [
      get(`/address?q=%2B447700900100*${DOMAIN}&type=name`), // no record: the standard's 404
      get(`/address?q=%2B447700900100*example.org&type=name`), // another domain
      get(`/address?q=%2B447700900100*${DOMAIN}&type=id`), // another type
      get(`/address/?q=%2B447700900100*${DOMAIN}&type=name`), // never a redirect
      post("/svc/wallets/address", { q: `${NUMBER}*example.org`, type: "name" }),
      post("/.well-known/stellar.toml", {}),
    ];
    for (const res of await Promise.all(misses)) await expectUniform404(res);
  });

  it("answers 503 with CORS when Stellar cannot be reached", async () => {
    fakeRpc(null, { down: true });
    const res = await get(`/address?q=%2B447700900100*${DOMAIN}&type=name`);
    expect(res.status).toBe(503);
    expectOpenAndUncached(res);
    expect(await res.json()).toEqual({ detail: "unavailable" });
  });
});

describe("routing", () => {
  it("takes the public path from the rewrite's hint when the host hides it", async () => {
    fakeRpc(found(owner));
    const health = await get("/api/svc?__path=%2Fsvc%2Fpepper%2Fhealth");
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({ service: "pepper" });

    const lookup = await get(`/api/svc?__path=%2Faddress&q=%2B447700900100*${DOMAIN}&type=name`);
    expect(lookup.status).toBe(200);
    expect(((await lookup.json()) as { account_id: string }).account_id).toBe(owner);

    const toml = await get("/api/svc?__path=%2F.well-known%2Fstellar.toml");
    expect(await toml.text()).toContain(`FEDERATION_SERVER="${ORIGIN}/address"`);
  });

  it("prefers the path it was really asked at over a hint", async () => {
    const res = await get("/svc/pepper/health?__path=%2Fsvc%2Fattester%2Fhealth");
    expect(await res.json()).toMatchObject({ service: "pepper" });
  });

  it("answers 404 with CORS for anything else", async () => {
    for (const path of ["/svc/nope/health", "/svc", "/api/svc", "/api/svc?__path=%2Fetc"]) {
      const res = await get(path);
      expect(res.status).toBe(404);
      expectOpenAndUncached(res);
      expect(await res.json()).toEqual({ error: "not_found" });
    }
    // Inside a service, the service's own 404.
    const inner = await get("/svc/attester/nope");
    expect(inner.status).toBe(404);
    expect(await inner.json()).toEqual({ error: "not_found" });
  });
});
