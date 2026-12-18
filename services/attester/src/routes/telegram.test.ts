import { env } from "cloudflare:test";
import { identifierForNumber, lookupKeyFromHex, newLookupSecret } from "@mergenpay/core";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import app from "../app";
import { fakeRpcs, found, NOT_FOUND, type FakeRpc } from "../fake-rpc";
import type { Settings } from "../settings";
import { CLIENT_ID, FAKE_ISSUER, FAKE_KEYS_URL, fakeTelegram } from "../telegram/fake-telegram";

// Linking a real number, from the app's first question to the signed voucher. Stellar and
// Telegram are faked. The "real" number is made up as well: +44 7700 900 xxx.

const BASE = "http://attester.test";
const RPC_URL = "https://rpc.test";
const CONTRACT = StrKey.encodeContract(new Uint8Array(32).fill(5));
const NUMBER = "+447700900555";
const attester = Keypair.random();
const secret = newLookupSecret();
const key = lookupKeyFromHex(secret, 1);

const settings: Settings = {
  ...env,
  DIRECTORY_CONTRACT_ID: CONTRACT,
  ATTESTER_SECRET: attester.secret(),
  RPC_URL,
  LOOKUP_SECRET: secret,
  LOOKUP_KEY_VERSION: "1",
  TELEGRAM_CLIENT_ID: CLIENT_ID,
  TELEGRAM_ISSUER: FAKE_ISSUER,
  TELEGRAM_KEYS_URL: FAKE_KEYS_URL,
};

let telegram: Awaited<ReturnType<typeof fakeTelegram>>;
beforeAll(async () => {
  telegram = await fakeTelegram();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

let callers = 0;
function post(path: string, body: unknown, with_: Settings = settings): Promise<Response> {
  callers += 1;
  const request = new Request(`${BASE}${path}`, {
    method: "POST",
    // Every request of a test comes from somebody else, so the limits stay out of the way.
    headers: { "Content-Type": "application/json", "cf-connecting-ip": `198.51.100.${callers}` },
    body: JSON.stringify(body),
  });
  return Promise.resolve(app.fetch(request, with_));
}

function network(stellar: FakeRpc, keys: FakeRpc = { json: telegram.jwks }) {
  return fakeRpcs({ [RPC_URL]: stellar, [FAKE_KEYS_URL]: keys });
}

async function start(owner: string): Promise<string> {
  const res = await post("/v1/numbers/telegram/start", { owner });
  expect(res.status).toBe(200);
  return ((await res.json()) as { nonce: string }).nonce;
}

/** Telegram's answer for this nonce, as the person's browser would hand it over. */
const answerFor = (nonce: string, claims = {}) =>
  telegram.token({ nonce, phone_number: NUMBER.slice(1), phone_number_verified: true, ...claims });

describe("a real number", () => {
  it("is linked for a month to the wallet that started, after Telegram's answer", async () => {
    const owner = Keypair.random().publicKey();
    const seen = network({ simulate: [NOT_FOUND] });
    const begun = await post("/v1/numbers/telegram/start", { owner });
    const { clientId, nonce, expiresAt } = (await begun.json()) as Record<string, string>;
    expect(clientId).toBe(CLIENT_ID);
    expect(Date.parse(expiresAt!) - Date.now()).toBeGreaterThan(590_000);

    const idToken = await answerFor(nonce!);
    const res = await post("/v1/numbers/telegram", { owner, nonce, idToken });
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const { number, voucher } = (await res.json()) as {
      number: string;
      voucher: Record<string, unknown> & { issuedAt: number; expiresAt: number };
    };
    expect(number).toBe(NUMBER);
    expect(voucher).toMatchObject({
      contractId: CONTRACT,
      attester: attester.publicKey(),
      owner,
      identifier: identifierForNumber(NUMBER, key.secretKey, 1, "bls"),
    });
    expect(voucher.expiresAt - voucher.issuedAt).toBe(30 * 86_400);

    // Neither Stellar nor Telegram is told the number or who the person is.
    for (const { url, body } of seen.calls) {
      expect(`${url} ${body}`).not.toContain(NUMBER.slice(1));
      expect(`${url} ${body}`).not.toContain("1234567890");
    }
    expect(
      seen.calls.filter((call) => call.url === FAKE_KEYS_URL).every((c) => c.body === "{}"),
    ).toBe(true);
  });

  it("stays with the wallet it already leads to, and says until when", async () => {
    const [owner, other] = [Keypair.random().publicKey(), Keypair.random().publicKey()];
    network({ simulate: [found(attester.publicKey(), other, { keyVersion: 1 })] });
    const nonce = await start(owner);
    const body = { owner, nonce, idToken: await answerFor(nonce) };
    const res = await post("/v1/numbers/telegram", body);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: "taken",
      until: new Date(1_800_000_000_000).toISOString(),
    });
  });

  it("can be linked again by the same wallet, an account or a contract", async () => {
    const smart = StrKey.encodeContract(new Uint8Array(32).fill(9));
    for (const owner of [Keypair.random().publicKey(), smart]) {
      network({ simulate: [found(attester.publicKey(), owner, { keyVersion: 1 })] });
      const nonce = await start(owner);
      const body = { owner, nonce, idToken: await answerFor(nonce) };
      const res = await post("/v1/numbers/telegram", body);
      expect(res.status, owner).toBe(201);
      expect(await res.json()).toMatchObject({ voucher: { owner } });
    }
  });
});

describe("somebody else's answer", () => {
  it("does not link a number to another wallet", async () => {
    const seen = network({ simulate: [NOT_FOUND] });
    const [victim, thief] = [Keypair.random().publicKey(), Keypair.random().publicKey()];
    const nonce = await start(victim);
    const idToken = await answerFor(nonce);

    // The nonce was made for the victim's wallet, and the answer carries that nonce.
    const borrowed = await post("/v1/numbers/telegram", { owner: thief, nonce, idToken });
    expect(borrowed.status).toBe(400);
    expect(await borrowed.json()).toEqual({ error: "nonce_invalid" });
    const own = await post("/v1/numbers/telegram", {
      owner: thief,
      nonce: await start(thief),
      idToken,
    });
    expect(own.status).toBe(401);
    expect(await own.json()).toEqual({ error: "token_nonce" });
    expect(seen.calls.some((call) => call.url === RPC_URL)).toBe(false);
  });

  it("works once", async () => {
    network({ simulate: [NOT_FOUND] });
    const owner = Keypair.random().publicKey();
    const nonce = await start(owner);
    const body = { owner, nonce, idToken: await answerFor(nonce) };
    expect((await post("/v1/numbers/telegram", body)).status).toBe(201);
    const again = await post("/v1/numbers/telegram", body);
    expect(again.status).toBe(401);
    expect(await again.json()).toEqual({ error: "token_used" });
  });

  it("works once, however its signature is written", async () => {
    network({ simulate: [NOT_FOUND] });
    const owner = Keypair.random().publicKey();
    const nonce = await start(owner);
    const idToken = await answerFor(nonce);
    expect((await post("/v1/numbers/telegram", { owner, nonce, idToken })).status).toBe(201);
    // The same bytes in another spelling: with the padding that the short form leaves out.
    const again = await post("/v1/numbers/telegram", { owner, nonce, idToken: `${idToken}==` });
    expect(again.status).toBe(401);
    expect(await again.json()).toEqual({ error: "token_used" });
  });
});

describe("when it does not work", () => {
  it("says what is missing, without the number in the answer", async () => {
    network({ simulate: [NOT_FOUND] });
    const owner = Keypair.random().publicKey();
    const nonce = await start(owner);
    const cases: Array<[number, string, object]> = [
      [403, "phone_missing", { phone_number: undefined }],
      [403, "phone_not_verified", { phone_number_verified: false }],
      [403, "phone_unsupported", { phone_number: "88801234567" }],
      [401, "token_audience", { aud: "1" }],
    ];
    for (const [status, error, claims] of cases) {
      const idToken = await answerFor(nonce, claims);
      const res = await post("/v1/numbers/telegram", { owner, nonce, idToken });
      expect(res.status, error).toBe(status);
      expect(await res.json()).toEqual({ error });
    }
  });

  it("lets the same answer be used again when Stellar could not be asked", async () => {
    const owner = Keypair.random().publicKey();
    network({ fails: "down" });
    const nonce = await start(owner);
    const body = { owner, nonce, idToken: await answerFor(nonce) };
    expect((await post("/v1/numbers/telegram", body)).status).toBe(503);
    network({ simulate: [NOT_FOUND] });
    expect((await post("/v1/numbers/telegram", body)).status).toBe(201);
  });

  it("refuses a request that is not one", async () => {
    const owner = Keypair.random().publicKey();
    expect((await post("/v1/numbers/telegram/start", { owner: "G" })).status).toBe(400);
    expect((await post("/v1/numbers/telegram", { owner, nonce: "x" })).status).toBe(400);
  });

  it("gives one wallet ten numbers an hour", async () => {
    network({ simulate: [NOT_FOUND] });
    const owner = Keypair.random().publicKey();
    const statuses: number[] = [];
    for (let login = 0; login < 11; login++) {
      const nonce = await start(owner);
      const idToken = await answerFor(nonce, { sub: `login ${login}` });
      statuses.push((await post("/v1/numbers/telegram", { owner, nonce, idToken })).status);
    }
    expect(statuses).toEqual([...Array(10).fill(201), 429]);
  });

  it("counts what is sent in a wallet's name against the sender, not the wallet", async () => {
    network({ simulate: [NOT_FOUND] });
    const owner = Keypair.random().publicKey();
    // Anybody can name a wallet and get a nonce for it.
    const nonce = await start(owner);
    for (let i = 0; i < 10; i++) {
      const junk = await post("/v1/numbers/telegram", { owner, nonce, idToken: "x" });
      expect(junk.status).toBe(401);
    }
    const idToken = await answerFor(nonce);
    expect((await post("/v1/numbers/telegram", { owner, nonce, idToken })).status).toBe(201);
    // An answer that was used does not count either, however often it comes back.
    for (let i = 0; i < 10; i++) {
      const again = await post("/v1/numbers/telegram", { owner, nonce, idToken });
      expect(again.status).toBe(401);
    }
    const next = await start(owner);
    const second = await answerFor(next, { sub: "the next login" });
    const linked = await post("/v1/numbers/telegram", { owner, nonce: next, idToken: second });
    expect(linked.status).toBe(201);
  });

  it("gives one address ten tries an hour, whatever it sends", async () => {
    network({ simulate: [NOT_FOUND] });
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      const owner = Keypair.random().publicKey();
      const request = new Request(`${BASE}/v1/numbers/telegram`, {
        method: "POST",
        headers: { "cf-connecting-ip": "203.0.113.77" },
        body: JSON.stringify({ owner, nonce: "0".repeat(72), idToken: "x" }),
      });
      statuses.push((await app.fetch(request, settings)).status);
    }
    expect(statuses).toEqual([...Array(10).fill(400), 429]);
  });
});

describe("the switch", () => {
  const off: Array<[string, Partial<Settings>]> = [
    ["no bot", { TELEGRAM_CLIENT_ID: "" }],
    ["not a Client ID", { TELEGRAM_CLIENT_ID: "123:secret" }],
    ["the published test key", { LOOKUP_SECRET: "", LOOKUP_KEY_VERSION: "" }],
    ["a broken lookup key", { LOOKUP_SECRET: "no" }],
    ["no key to sign with", { ATTESTER_SECRET: "", ATTESTER_ADDRESS: attester.publicKey() }],
    ["no contract", { DIRECTORY_CONTRACT_ID: "" }],
    ["the main network", { MERGEN_NETWORK: "mainnet", ATTESTER_ADDRESS: attester.publicKey() }],
  ];

  it.each(off)("is off with %s", async (_why, change) => {
    const seen = network({});
    const with_ = { ...settings, ...change };
    const owner = Keypair.random().publicKey();
    for (const [path, body] of [
      ["/v1/numbers/telegram/start", { owner }],
      ["/v1/numbers/telegram", { owner, nonce: "x", idToken: "x" }],
    ] as const) {
      const res = await post(path, body, with_);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "not_found" });
    }
    const options = await app.fetch(new Request(`${BASE}/v1/options`), with_);
    expect(((await options.json()) as { telegram: boolean }).telegram).toBe(false);
    expect(seen.calls).toHaveLength(0);
  });

  it("is on with all of it", async () => {
    const options = await app.fetch(new Request(`${BASE}/v1/options`), settings);
    expect(await options.json()).toEqual({ demo: true, telegram: true });
  });
});
