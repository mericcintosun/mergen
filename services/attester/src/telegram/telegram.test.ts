import { Keypair } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeRpcs } from "../fake-rpc";
import { CLIENT_ID, FAKE_ISSUER, FAKE_KEYS_URL, fakeTelegram, tamper } from "./fake-telegram";
import { TelegramKeys } from "./keys";
import { checkNonce, makeNonce, NONCE_SECONDS } from "./nonce";
import { phoneFromToken, type Expected } from "./token";
import { UsedOnce } from "./used";

// Telegram's login answers, checked against an issuer made for the test. Made-up numbers only.

const now = Math.floor(Date.now() / 1000);
const owner = Keypair.random().publicKey();

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the nonce", () => {
  const secret = Keypair.random().secret();

  it("fits the wallet it was made for, until it ends", async () => {
    const { nonce, expiresAt } = await makeNonce(secret, owner, now);
    expect(expiresAt).toBe(now + NONCE_SECONDS);
    // It travels in an address, so it may hold nothing that has to be escaped.
    expect(nonce).toMatch(/^[0-9a-f]{72}$/);
    expect(await checkNonce(secret, owner, nonce, now)).toBe("ok");
    expect(await checkNonce(secret, owner, nonce, expiresAt - 1)).toBe("ok");
    expect(await checkNonce(secret, owner, nonce, expiresAt)).toBe("nonce_expired");
  });

  it("fits nobody else, and cannot be given a later end or made by hand", async () => {
    const { nonce } = await makeNonce(secret, owner, now);
    const other = Keypair.random();
    const later = (now + 2 * NONCE_SECONDS).toString(16).padStart(8, "0") + nonce.slice(8);
    expect(await checkNonce(secret, other.publicKey(), nonce, now)).toBe("nonce_invalid");
    expect(await checkNonce(other.secret(), owner, nonce, now)).toBe("nonce_invalid");
    for (const wrong of [later, "", "n-1", "0".repeat(72), nonce.slice(1), `${nonce}0`]) {
      expect(await checkNonce(secret, owner, wrong, now), wrong).toBe("nonce_invalid");
    }
  });
});

describe("the signed answer", () => {
  const nonce = "n-1";
  const good = { nonce, phone_number: "447700900123", phone_number_verified: true };
  const expected: Expected = { issuer: FAKE_ISSUER, clientId: CLIENT_ID, nonce, now };

  async function read(token: string, jwks: unknown, with_: Partial<Expected> = {}) {
    fakeRpcs({ [FAKE_KEYS_URL]: { json: jwks } });
    return phoneFromToken(token, new TelegramKeys(FAKE_KEYS_URL), { ...expected, ...with_ });
  }

  it("gives the number, with or without the flag that says it was verified", async () => {
    const telegram = await fakeTelegram();
    const unflagged = { nonce, phone_number: good.phone_number };
    for (const claims of [good, unflagged, { ...good, aud: ["1", Number(CLIENT_ID)] }]) {
      const result = await read(await telegram.token(claims), telegram.jwks);
      expect(result).toMatchObject({ ok: true, number: "+447700900123" });
    }
  });

  it("refuses every other answer, each with its own reason", async () => {
    const telegram = await fakeTelegram();
    const token = await telegram.token(good);
    const cases: Array<[string, string]> = [
      ["token_malformed", "not a token"],
      ["token_malformed", "a.b.c"],
      ["token_malformed", `${token}${"x".repeat(8192)}`],
      ["token_algorithm", await telegram.token(good, { alg: "none" })],
      ["token_algorithm", await telegram.token(good, { alg: "HS256" })],
      ["token_algorithm", await telegram.token(good, { kid: undefined })],
      ["token_unknown_key", await telegram.token(good, { kid: "another" })],
      ["token_signature", tamper(token, { ...good, phone_number: "447700900999" })],
      ["token_signature", await (await fakeTelegram()).token(good)],
      ["token_issuer", await telegram.token({ ...good, iss: "https://example.test" })],
      ["token_audience", await telegram.token({ ...good, aud: "999" })],
      ["token_expired", await telegram.token({ ...good, iat: now - 4000, exp: now - 400 })],
      ["token_not_fresh", await telegram.token({ ...good, iat: now - 700 })],
      ["token_not_fresh", await telegram.token({ ...good, iat: now + 700 })],
      ["token_nonce", await telegram.token({ ...good, nonce: "n-2" })],
      ["token_nonce", await telegram.token({ ...good, nonce: undefined })],
      ["phone_missing", await telegram.token({ ...good, phone_number: undefined })],
      ["phone_not_verified", await telegram.token({ ...good, phone_number_verified: false })],
      ["phone_not_verified", await telegram.token({ ...good, phone_number_verified: "true" })],
      // An anonymous number of Telegram's own, and something that is no number at all.
      ["phone_unsupported", await telegram.token({ ...good, phone_number: "88801234567" })],
      ["phone_unsupported", await telegram.token({ ...good, phone_number: "12" })],
    ];
    for (const [error, wrong] of cases) {
      expect(await read(wrong, telegram.jwks), error).toEqual({ ok: false, error });
    }
  });

  it("does not trust a short key, whoever publishes it", async () => {
    const weak = await fakeTelegram("oidc-1", 1024);
    expect(await read(await weak.token(good), weak.jwks)).toEqual({
      ok: false,
      error: "token_signature",
    });
  });
});

describe("Telegram's keys", () => {
  const MINUTE = 60_000;

  it("are read once and kept, and an unknown name asks again once a minute at most", async () => {
    const { jwks } = await fakeTelegram();
    const asked = fakeRpcs({ [FAKE_KEYS_URL]: { json: jwks } });
    const keys = new TelegramKeys(FAKE_KEYS_URL);
    const start = 10 * MINUTE;
    expect(await keys.find("oidc-1", start)).toMatchObject({ kid: "oidc-1", kty: "RSA" });
    expect(await keys.find("oidc-1", start + MINUTE)).toMatchObject({ kid: "oidc-1" });
    expect(asked.calls).toHaveLength(1);
    for (let i = 0; i < 20; i++) expect(await keys.find(`made-up-${i}`, start + i)).toBeNull();
    expect(asked.calls).toHaveLength(1);
    expect(await keys.find("oidc-2", start + MINUTE)).toBeNull();
    expect(asked.calls).toHaveLength(2);
  });

  it("find a new key that Telegram has added", async () => {
    const [old, added] = [await fakeTelegram("oidc-1"), await fakeTelegram("oidc-2")];
    const keys = new TelegramKeys(FAKE_KEYS_URL);
    fakeRpcs({ [FAKE_KEYS_URL]: { json: old.jwks } });
    expect(await keys.find("oidc-1", MINUTE)).not.toBeNull();
    fakeRpcs({ [FAKE_KEYS_URL]: { json: added.jwks } });
    expect(await keys.find("oidc-2", 2 * MINUTE)).toMatchObject({ kid: "oidc-2" });
  });

  it("stay in use while Telegram cannot be asked, and are unavailable without any", async () => {
    const { jwks } = await fakeTelegram();
    const keys = new TelegramKeys(FAKE_KEYS_URL);
    fakeRpcs({ [FAKE_KEYS_URL]: { fails: "down" } });
    expect(await keys.find("oidc-1", MINUTE)).toBe("unavailable");
    fakeRpcs({ [FAKE_KEYS_URL]: { json: jwks } });
    expect(await keys.find("oidc-1", 2 * MINUTE)).toMatchObject({ kid: "oidc-1" });
    fakeRpcs({ [FAKE_KEYS_URL]: { fails: "down" } });
    expect(await keys.find("oidc-1", 2 * MINUTE + 24 * 3600_000)).toMatchObject({ kid: "oidc-1" });
  });
});

describe("a login answer", () => {
  it("works once, and again after a failure that was not the person's", () => {
    const used = new UsedOnce();
    expect(used.take("a", 100, 0)).toBe(true);
    expect(used.take("a", 100, 1)).toBe(false);
    used.release("a");
    expect(used.take("a", 100, 2)).toBe(true);
  });
});
