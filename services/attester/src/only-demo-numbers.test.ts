import { env } from "cloudflare:test";
import {
  bytesToHex,
  identifierForNumber,
  isDemoNumber,
  lookupKeyFromHex,
  newLookupSecret,
} from "@mergenpay/core";
import { Keypair, scValToNative, StrKey, xdr } from "@stellar/stellar-sdk";
import { afterEach, expect, it, vi } from "vitest";
import app from "./app";
import { canSign, chainOf, signVoucher } from "./chain";
import { demoNumber, slotOf, type Slot } from "./demo-numbers";
import { fakeRpcs, NOT_FOUND } from "./fake-rpc";
import type { Settings } from "./settings";

// This service cannot vouch for a real number, whatever it is asked. So these tests look at
// what was signed, and not at what the answer says about it. The host is set up like the public
// site's, with a secret lookup key: until a contract took over, real numbers were linked there.
// The "real" ones are made up as well: +1 212 555 01xx is kept for fiction, like our demo range.

const BASE = "http://attester.test";
const RPC_URL = "https://rpc.test";
const CONTRACT = StrKey.encodeContract(new Uint8Array(32).fill(5));
const REAL = "+12125550123";
const WEEK = 7 * 24 * 3600;
const attester = Keypair.random();
const secret = newLookupSecret();
const key = lookupKeyFromHex(secret, 1);

const settings = {
  ...env,
  DIRECTORY_CONTRACT_ID: CONTRACT,
  ATTESTER_SECRET: attester.secret(),
  RPC_URL,
  LOOKUP_SECRET: secret,
  LOOKUP_KEY_VERSION: "1",
  // A host may still have this from before. Nothing reads it.
  TELEGRAM_CLIENT_ID: "8123456789",
} as Settings;

const identifierOf = (number: string, version: 1 | 2 = 1) =>
  identifierForNumber(number, key.secretKey, key.keyVersion, "bls", version);

let callers = 0;
/** Every request comes from somebody else, so the limits stay out of the way. */
function send(path: string, init: RequestInit = {}): Promise<Response> {
  callers += 1;
  const headers = {
    "Content-Type": "application/json",
    "cf-connecting-ip": `198.51.100.${callers}`,
  };
  return Promise.resolve(app.fetch(new Request(`${BASE}${path}`, { ...init, headers }), settings));
}
const post = (path: string, body: unknown) =>
  send(path, { method: "POST", body: JSON.stringify(body) });

/** The arguments of the one call that a voucher's signature allows, in the contract's order. */
function signedCall(authEntry: string): unknown[] {
  const entry = xdr.SorobanAuthorizationEntry.fromXDR(authEntry, "base64");
  const { function: called, subInvocations } = entry.rootInvocation;
  expect(subInvocations).toHaveLength(0);
  if (called.type !== "sorobanAuthorizedFunctionTypeContractFn") throw new Error("not a call");
  expect(called.contractFn.functionName.toString()).toBe("register");
  return called.contractFn.args.map((arg) => scValToNative(arg));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

it("signs for a made-up number, whatever else a request says", async () => {
  fakeRpcs({ [RPC_URL]: { simulate: [NOT_FOUND] } });
  const wishes: Array<Record<string, unknown>> = [
    {},
    { identifier: identifierOf(REAL) },
    { identifier: identifierOf(REAL, 2), version: 2 },
    { slot: 1000 },
    { slot: Number(REAL.slice(1)) },
    { e164: REAL, phone_number: REAL.slice(1), numbers: [REAL] },
    { nonce: "00".repeat(36), idToken: "a.b.c" },
    {
      number: "+447700900321",
      identifier: identifierOf(REAL),
      attester: Keypair.random().publicKey(),
      contractId: StrKey.encodeContract(new Uint8Array(32).fill(6)),
      expiresAt: 4_102_444_800,
      issuedAt: 1,
      authEntry: "AAAA",
    },
  ];
  for (const wish of wishes) {
    const owner = Keypair.random().publicKey();
    const res = await post("/v1/demo/voucher", { owner, ...wish });
    const what = JSON.stringify(Object.keys(wish));
    expect(res.status, what).toBe(201);
    const { number, voucher } = (await res.json()) as {
      number: string;
      voucher: { authEntry: string };
    };
    expect(isDemoNumber(number), what).toBe(true);
    const [by, identifier, to, customer, listed, until, from] = signedCall(voucher.authEntry);
    expect(bytesToHex(identifier as Uint8Array), what).toBe(identifierOf(number));
    expect([by, to, customer, listed]).toEqual([attester.publicKey(), owner, null, true]);
    expect(Number(until) - Number(from), what).toBe(WEEK);
  }
});

it("refuses every number outside the range, however it is written", async () => {
  const rpc = fakeRpcs({ [RPC_URL]: { simulate: [NOT_FOUND] } });
  const owner = Keypair.random().publicKey();
  const outside: unknown[] = [
    REAL,
    "+447700899999",
    "+447700901000",
    "+4477009001234",
    "+44770090012",
    "+447700900321\n",
    " +447700900321",
    "+447700900321 ",
    `+447700900321,${REAL}`,
    `${REAL}+447700900321`,
    "447700900321",
    "00447700900321",
    "\uff0b447700900321", // a full-width plus
    "+44770090032\uff11", // a full-width 1
    // Not even text.
    447700900321,
    ["+447700900321"],
    { e164: REAL },
    null,
  ];
  for (const number of outside) {
    const res = await post("/v1/demo/voucher", { owner, number });
    expect(res.status, JSON.stringify(number)).toBe(400);
    expect(await res.text()).not.toContain("voucher");
  }
  // Nothing was signed: a signature needs the newest ledger, and nobody was asked for it.
  expect(rpc.calls).toHaveLength(0);
});

it("has nothing left at the old addresses for real numbers", async () => {
  const rpc = fakeRpcs({});
  const proof = { owner: Keypair.random().publicKey(), nonce: "00".repeat(36), idToken: "a.b.c" };
  const gone: Array<() => Promise<Response>> = [
    () => post("/v1/numbers/telegram/start", proof),
    () => post("/v1/numbers/telegram", proof),
    () => send("/v1/numbers/telegram"),
    () => send("/v1/options"),
    () => post("/v1/options", {}),
  ];
  const seen = async (res: Response) => [res.status, [...res.headers], await res.text()];
  const unknown = await seen(await send("/v1/nobody-has-ever-heard-of-this"));
  expect(unknown[0]).toBe(404);
  expect(unknown[2]).toBe(JSON.stringify({ error: "not_found" }));
  for (const ask of gone) expect(await seen(await ask())).toEqual(unknown);
  expect(rpc.calls).toHaveLength(0);
});

it("cannot be made to by its own code either: a voucher is for the slot of a demo number", async () => {
  const rpc = fakeRpcs({ [RPC_URL]: { simulate: [NOT_FOUND] } });
  const chain = chainOf(settings);
  if (!canSign(chain)) throw new Error("this host has a key");
  const rest = { owner: Keypair.random().publicKey(), issuedAt: 1, expiresAt: 2 };
  // The compiler takes only what demo-numbers.ts has made: `pnpm typecheck` fails if this passes.
  // @ts-expect-error a plain number is not a slot
  await expect(signVoucher(chain, key, { slot: 1000, ...rest })).rejects.toThrow(RangeError);
  // And who gets past the compiler does not get past the range.
  for (const slot of [-1, 0.5, Number.NaN, Number(REAL.slice(1)), REAL, identifierOf(REAL)]) {
    const forced = signVoucher(chain, key, { slot: slot as Slot, ...rest });
    await expect(forced, String(slot)).rejects.toThrow(RangeError);
  }
  expect(rpc.calls).toHaveLength(0);

  const range = Array.from({ length: 1000 }, (_, n) => demoNumber(n as Slot));
  expect(range.every(isDemoNumber)).toBe(true);
  expect(new Set(range).size).toBe(1000);
  expect(slotOf(REAL)).toBeNull();
});
