import { env } from "cloudflare:test";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { MAINNET } from "@mergenpay/sdk";
import { identifierForNumber, lookupKeyFromHex, newLookupSecret } from "@mergenpay/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import app from "./app";
import { chainOf } from "./chain";
import { EXPIRED, NOT_FOUND, fakeRpcs, found, recordVal, type Invocation } from "./fake-rpc";
import { lookupKeyOf, passphraseOf, type Settings } from "./settings";

// The main network, and a lookup key of this host's own. Every answer comes from a fake RPC:
// nothing here reaches a network. Fictional numbers only (+44 7700 900 xxx).

const BASE = "http://attester.test";
const FIRST = "https://rpc-one.test";
const SECOND = "https://rpc-two.test";
const CONTRACT = StrKey.encodeContract(new Uint8Array(32).fill(9));
const NUMBER = "+447700900900";
const attester = Keypair.random().publicKey();
const owner = Keypair.random().publicKey();
const secret = newLookupSecret();
const key = lookupKeyFromHex(secret, 1);

/** The settings of the main-network host. It holds no signing key. */
const mainnet: Settings = {
  ...env,
  MERGEN_NETWORK: "mainnet",
  DIRECTORY_CONTRACT_ID: CONTRACT,
  ATTESTER_ADDRESS: attester,
  ATTESTER_SECRET: "",
  RPC_URL: FIRST,
  RPC_URL_FALLBACK: SECOND,
  LOOKUP_SECRET: secret,
  LOOKUP_KEY_VERSION: "1",
};

const hit = found(attester, owner, { keyVersion: 1 });

function call(path: string, body?: unknown, settings: Settings = mainnet): Promise<Response> {
  const init = body === undefined ? undefined : { method: "POST", body: JSON.stringify(body) };
  return Promise.resolve(app.fetch(new Request(`${BASE}${path}`, init), settings));
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("a host on the main network", () => {
  it("says what it is on /health, with public values only", async () => {
    const res = await call("/health");
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({
      ok: true,
      service: "attester",
      network: "mainnet",
      keyVersion: 1,
      store: "stellar",
      contractId: CONTRACT,
      attester,
    });
    expect(text).not.toContain(secret);
  });

  it("finds a number with its own lookup key, not with the published test key", async () => {
    const rpc = fakeRpcs({ [FIRST]: { simulate: [hit] } });
    const res = await call("/v1/lookup", { number: NUMBER });
    expect(res.status).toBe(200);
    const identifier = identifierForNumber(NUMBER, key.secretKey, 1, "bls");
    expect(await res.json()).toMatchObject({
      status: "found",
      record: { identifier, owner, store: "stellar", identifierMode: "bls" },
    });
    expect(rpc.calls).toHaveLength(1);
    // Neither the number nor the key is in what the RPC was sent.
    expect(rpc.calls[0]!.body).not.toContain(NUMBER.slice(1));
    expect(rpc.calls[0]!.body).not.toContain(secret);
  });

  it("hands out no numbers, no vouchers and no money, and has no stand-in store", async () => {
    const rpc = fakeRpcs({});
    const bodies: Array<[string, unknown]> = [
      ["/v1/demo/voucher", { owner }],
      ["/v1/demo/claim", { owner, ts: 1, sig: "x" }],
      ["/v1/demo/revoke", { identifier: "ab".repeat(32), owner, ts: 1, sig: "x" }],
      ["/v1/dev/fund", { address: owner }],
    ];
    for (const [path, body] of bodies) {
      const res = await call(path, body);
      expect(res.status, path).toBe(404);
      expect(await res.json()).toEqual({ error: "not_found" });
    }
    expect(rpc.calls).toHaveLength(0);
  });

  it("never looks at a signing key that was set there by mistake", async () => {
    const signer = Keypair.random();
    const read = vi.fn(() => signer.secret());
    const settings = Object.defineProperty({ ...mainnet }, "ATTESTER_SECRET", { get: read });
    expect(chainOf(settings)).toMatchObject({ attester, secret: null });
    fakeRpcs({ [FIRST]: { simulate: [NOT_FOUND] } });
    expect((await call("/health", undefined, settings)).status).toBe(200);
    expect((await call("/v1/demo/voucher", { owner }, settings)).status).toBe(404);
    expect(await (await call("/v1/lookup", { number: NUMBER }, settings)).json()).toEqual({
      status: "none",
    });
    expect(read).not.toHaveBeenCalled();
    // The key alone is not enough to say whose records to read.
    expect(chainOf({ ...settings, ATTESTER_ADDRESS: "" })).toBeNull();
  });

  it("goes by its attester for every number, also when a contract for others is set", async () => {
    // Those contracts are for the test network: parts of what they check with are not audited,
    // and everybody knows the key of the one for practice numbers.
    const real = "+12125550123"; // made up, like every number here
    const elsewhere = StrKey.encodeContract(new Uint8Array(32).fill(8));
    for (const set of [
      { TELEGRAM_ATTESTER: elsewhere },
      { TELEGRAM_ATTESTER: "no contract" },
      { PRACTICE_ATTESTER: elsewhere },
      { PRACTICE_ATTESTER: "no contract" },
    ]) {
      const settings = { ...mainnet, ...set };
      expect(chainOf(settings)).toEqual(chainOf(mainnet));
      const health = await (await call("/health", undefined, settings)).json();
      expect(health).toEqual(await (await call("/health")).json());

      const asked: unknown[] = [];
      const simulate = ({ args }: Invocation) => {
        asked.push(args[1]);
        return hit;
      };
      fakeRpcs({ [FIRST]: { simulate } });
      const identifier = identifierForNumber(real, key.secretKey, 1, "bls");
      const byNumber = await call("/v1/lookup", { number: real }, settings);
      expect(await byNumber.json()).toMatchObject({ record: { identifier, attester } });
      const byIdentifier = await call(`/v1/records/${identifier}`, undefined, settings);
      expect(await byIdentifier.json()).toMatchObject({ record: { identifier, attester } });
      expect(asked).toEqual([[attester], [attester]]);
    }
  });

  it("answers 503 instead of falling back to the test key or the stand-in store", async () => {
    const rpc = fakeRpcs({});
    const broken: Array<Partial<Settings>> = [
      { LOOKUP_SECRET: "" },
      { LOOKUP_SECRET: "not a secret" },
      { LOOKUP_KEY_VERSION: "" },
      { LOOKUP_KEY_VERSION: "0" },
      { LOOKUP_KEY_VERSION: "one" },
      { DIRECTORY_CONTRACT_ID: "" },
      { ATTESTER_ADDRESS: "" },
      { ATTESTER_ADDRESS: "not an address" },
    ];
    for (const missing of broken) {
      const settings = { ...mainnet, ...missing };
      const what = JSON.stringify(Object.keys(missing));
      expect((await call("/health", undefined, settings)).status, what).toBe(503);
      const lookup = await call("/v1/lookup", { number: NUMBER }, settings);
      expect(lookup.status, what).toBe(503);
      expect(await lookup.json()).toEqual({ error: "unavailable", status: "unavailable" });
      const record = await call(`/v1/records/${"ab".repeat(32)}`, undefined, settings);
      expect(record.status, what).toBe(503);
    }
    expect(rpc.calls).toHaveLength(0);
  });

  it("reads with the main network's own servers unless it is given others", () => {
    const settings = { ...mainnet, RPC_URL: "", RPC_URL_FALLBACK: "" };
    expect(chainOf(settings)).toMatchObject({
      network: "mainnet",
      networkPassphrase: MAINNET.networkPassphrase,
      rpcUrl: MAINNET.rpcUrls[0],
      fallbackRpcUrl: MAINNET.rpcUrls[1],
    });
    // Its passphrase is the main network's, whatever NETWORK_PASSPHRASE says.
    expect(passphraseOf({ ...mainnet, NETWORK_PASSPHRASE: "another" })).toBe(
      MAINNET.networkPassphrase,
    );
  });
});

describe("the second RPC", () => {
  it("is asked once when the first one cannot answer", async () => {
    const rpc = fakeRpcs({ [FIRST]: { fails: "down" }, [SECOND]: { simulate: [hit] } });
    const res = await call("/v1/lookup", { number: NUMBER });
    expect(await res.json()).toMatchObject({ status: "found", record: { owner } });
    expect(rpc.calls.map((c) => c.url)).toEqual([FIRST, SECOND]);
  });

  it("is asked when the first one stays silent, without a long wait", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("AbortSignal", { ...AbortSignal, timeout: timeoutSignal });
    const rpc = fakeRpcs({ [FIRST]: { fails: "silent" }, [SECOND]: { simulate: [hit] } });
    const answer = call("/v1/lookup", { number: NUMBER });
    await vi.advanceTimersByTimeAsync(2_400);
    expect(rpc.calls.map((c) => c.url)).toEqual([FIRST]);
    await vi.advanceTimersByTimeAsync(200);
    expect(await (await answer).json()).toMatchObject({ status: "found" });
    expect(rpc.calls.map((c) => c.url)).toEqual([FIRST, SECOND]);
  });

  it("is not asked when the first one answered, whatever the answer was", async () => {
    for (const simulate of [
      [NOT_FOUND],
      [EXPIRED, { results: [{ xdr: recordVal(owner, 1_700_000_000, 1).toXdr("base64") }] }],
      [hit],
    ]) {
      const rpc = fakeRpcs({ [FIRST]: { simulate }, [SECOND]: { fails: "down" } });
      expect((await call("/v1/lookup", { number: NUMBER })).status).toBe(200);
      expect(rpc.calls.every((c) => c.url === FIRST)).toBe(true);
    }
  });

  it("leaves the answer at unavailable when neither can answer", async () => {
    const rpc = fakeRpcs({ [FIRST]: { fails: "down" }, [SECOND]: { fails: "down" } });
    expect((await call("/v1/lookup", { number: NUMBER })).status).toBe(503);
    expect(rpc.calls.map((c) => c.url)).toEqual([FIRST, SECOND]);
  });
});

describe("on the test network", () => {
  const testnet: Settings = {
    ...env,
    DIRECTORY_CONTRACT_ID: CONTRACT,
    ATTESTER_ADDRESS: attester,
    ATTESTER_SECRET: "",
    RPC_URL: FIRST,
  };

  it("an attester's address alone is enough to read, and not to sign", async () => {
    expect(chainOf(testnet)).toMatchObject({ attester, secret: null, fallbackRpcUrl: null });
    fakeRpcs({ [FIRST]: { simulate: [found(attester, owner)] } });
    const res = await call("/v1/lookup", { number: NUMBER }, testnet);
    expect(await res.json()).toMatchObject({
      status: "found",
      record: { owner, identifierMode: "bls-test-key" },
    });
    expect((await call("/v1/demo/voucher", { owner }, testnet)).status).toBe(404);
  });

  it("signs under its key's own address, also when another address is named", () => {
    const signer = Keypair.random();
    const both = { ...testnet, ATTESTER_SECRET: signer.secret() };
    expect(chainOf(both)).toMatchObject({
      attester: signer.publicKey(),
      secret: signer.secret(),
    });
  });

  it("signs a voucher with the second server's help when the first one cannot answer", async () => {
    const signer = Keypair.random();
    const both = { ...testnet, ATTESTER_SECRET: signer.secret(), RPC_URL_FALLBACK: SECOND };
    const rpc = fakeRpcs({ [FIRST]: { fails: "down" }, [SECOND]: { simulate: [NOT_FOUND] } });
    const res = await call("/v1/demo/voucher", { owner }, both);
    expect(res.status).toBe(201);
    // The number is free according to the second server, and so is the newest ledger from it.
    expect(rpc.calls.at(-1)).toMatchObject({ url: SECOND, method: "getLatestLedger" });
  });

  it("uses a lookup key of its own when it has one, and never a broken one", async () => {
    expect(lookupKeyOf(testnet)).toMatchObject({ testKey: true, keyVersion: 0 });
    const own = { ...testnet, LOOKUP_SECRET: secret, LOOKUP_KEY_VERSION: "3" };
    expect(lookupKeyOf(own)).toMatchObject({ testKey: false, keyVersion: 3 });
    expect(await (await call("/health", undefined, own)).json()).toMatchObject({
      network: "testnet",
      keyVersion: 3,
    });
    expect((await call("/health", undefined, { ...own, LOOKUP_SECRET: "no" })).status).toBe(503);
  });

  it("turns the funding proxy off without a Friendbot address", async () => {
    const res = await call("/v1/dev/fund", { address: owner }, { ...testnet, FRIENDBOT_URL: "" });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  });
});

/** AbortSignal.timeout runs on the runtime's own clock; this one runs on the test's. */
function timeoutSignal(ms: number): AbortSignal {
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}
