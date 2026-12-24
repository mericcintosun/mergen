import { env } from "cloudflare:test";
import {
  PRACTICE_RANGE,
  bytesToHex,
  identifierForNumber,
  lookupKeyFromHex,
  newLookupSecret,
} from "@mergenpay/core";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import app from "./app";
import { chainOf } from "./chain";
import { EXPIRED, fakeRpcs, found, NOT_FOUND, recordVal, returns, type FakeRpc } from "./fake-rpc";
import type { Settings } from "./settings";

// Whose word counts for a number. A made-up one is this service's to vouch for, a real one the
// contract's that checks what Telegram has signed. Apps that read Stellar themselves go by the
// same rule (`vouchingFor` in @mergenpay/sdk), so every reader has to give the same answer.
// The "real" number is made up as well: +1 212 555 01xx is kept for fiction, like our demo range.

const BASE = "http://attester.test";
const RPC_URL = "https://rpc.test";
const SECOND = "https://rpc-two.test";
const contract = (byte: number) => StrKey.encodeContract(new Uint8Array(32).fill(byte));
const DIRECTORY = contract(7);
const TELEGRAM = contract(8);
const DEMO = "+447700900214";
const REAL = "+12125550123";
const signer = Keypair.random();
const OURS = signer.publicKey();
const owner = Keypair.random().publicKey();
const secret = newLookupSecret();
const key = lookupKeyFromHex(secret, 1);

const settings: Settings = {
  ...env,
  DIRECTORY_CONTRACT_ID: DIRECTORY,
  ATTESTER_SECRET: signer.secret(),
  TELEGRAM_ATTESTER: TELEGRAM,
  RPC_URL,
  LOOKUP_SECRET: secret,
  LOOKUP_KEY_VERSION: "1",
};

/** The two identifiers of a number: v1 for who vouches with a key, v2 for the contract. */
const v1 = (number: string) => identifierForNumber(number, key.secretKey, 1, "bls", 1);
const v2 = (number: string) => identifierForNumber(number, key.secretKey, 1, "bls", 2);

function call(path: string, body?: unknown, with_ = settings): Promise<Response> {
  const init = body === undefined ? undefined : { method: "POST", body: JSON.stringify(body) };
  return Promise.resolve(app.fetch(new Request(`${BASE}${path}`, init), with_));
}
const lookup = async (number: string, with_ = settings) =>
  (await call("/v1/lookup", { number }, with_)).json();
const record = async (identifier: string, with_ = settings) =>
  (await call(`/v1/records/${identifier}`, undefined, with_)).json();

type Entry = { by: string; identifier: string; says?: unknown };

/** The directory with these records in it, and a list of what it was asked: whose, and which. */
function directory(entries: Entry[], more: FakeRpc = {}) {
  const asked: Array<[by: unknown, identifier: string]> = [];
  const simulate: FakeRpc["simulate"] = ({ source, contractId, method, args }) => {
    // A contract that vouches cannot send a transaction, so nobody in particular asks.
    expect(source).toBe(StrKey.encodeEd25519PublicKey(new Uint8Array(32)));
    expect(contractId).toBe(DIRECTORY);
    const identifier = bytesToHex(args[0] as Uint8Array);
    if (method === "get") return returns(recordVal(owner, 1_700_000_123, 1));
    expect([method, args[2]]).toEqual(["resolve", 0n]);
    const [by, ...others] = args[1] as string[];
    expect(others).toHaveLength(0);
    asked.push([by, identifier]);
    const entry = entries.find((e) => e.by === by && e.identifier === identifier);
    return entry ? (entry.says ?? found(entry.by, owner, { keyVersion: 1 })) : NOT_FOUND;
  };
  const rpc = fakeRpcs({ [RPC_URL]: { simulate, ...more }, [SECOND]: { simulate } });
  return { asked, calls: rpc.calls };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a lookup by number", () => {
  it("takes this service's word for a made-up number, and says whose word it is", async () => {
    const { asked } = directory([{ by: OURS, identifier: v1(DEMO) }]);
    expect(await lookup(DEMO)).toMatchObject({
      status: "found",
      record: { owner, attester: OURS, identifier: v1(DEMO), identifierMode: "bls" },
    });
    expect(asked).toEqual([[OURS, v1(DEMO)]]);
  });

  it("takes the contract's for a real one, under the identifier that it proves", async () => {
    const { asked, calls } = directory([{ by: TELEGRAM, identifier: v2(REAL) }]);
    expect(await lookup(REAL)).toMatchObject({
      status: "found",
      record: { owner, attester: TELEGRAM, identifier: v2(REAL), identifierMode: "bls" },
    });
    expect(asked).toEqual([[TELEGRAM, v2(REAL)]]);
    expect(calls.every(({ body }) => !body.includes(REAL.slice(1)))).toBe(true);
  });

  it("does not take our word for a real number, nor the contract's for a made-up one", async () => {
    const { asked } = directory([
      // Such as a link from before the contract, or one that somebody made with our key.
      { by: OURS, identifier: v1(REAL) },
      { by: OURS, identifier: v2(REAL) },
      { by: TELEGRAM, identifier: v1(DEMO) },
      { by: TELEGRAM, identifier: v2(DEMO) },
    ]);
    expect(await lookup(REAL)).toEqual({ status: "none" });
    expect(await lookup(DEMO)).toEqual({ status: "none" });
    expect(asked).toEqual([
      [TELEGRAM, v2(REAL)],
      [OURS, v1(DEMO)],
    ]);
  });

  it("goes by the same rule for somebody who can pay into a shared account", async () => {
    const says = found(TELEGRAM, owner, { keyVersion: 1, customer: 4_150_000n });
    const { asked } = directory([{ by: TELEGRAM, identifier: v2(REAL), says }]);
    expect(await lookup(REAL)).toEqual({ status: "none" });
    expect(await (await call("/v1/lookup", { number: REAL, shared: true })).json()).toEqual({
      status: "found",
      record: { owner, attester: TELEGRAM, muxedId: "4150000" },
    });
    expect(asked).toEqual(Array(3).fill([TELEGRAM, v2(REAL)]));
  });

  it("says when a real number's link has ended, and asks a second server when it has to", async () => {
    directory([{ by: TELEGRAM, identifier: v2(REAL), says: EXPIRED }]);
    expect(await lookup(REAL)).toEqual({
      status: "expired",
      expiredAt: new Date(1_700_000_123_000).toISOString(),
    });

    const { asked } = directory([{ by: TELEGRAM, identifier: v2(REAL) }], { fails: "down" });
    const both = { ...settings, RPC_URL_FALLBACK: SECOND };
    expect(await lookup(REAL, both)).toMatchObject({ record: { attester: TELEGRAM } });
    expect(asked).toEqual([[TELEGRAM, v2(REAL)]]);
    expect((await call("/v1/lookup", { number: REAL })).status).toBe(503);
  });
});

describe("a lookup by identifier, which does not say what kind of number it is", () => {
  it("asks both, and the record says whose word it is", async () => {
    const { asked } = directory([
      { by: OURS, identifier: v1(DEMO) },
      { by: TELEGRAM, identifier: v2(REAL) },
    ]);
    expect(await record(v1(DEMO))).toMatchObject({ status: "found", record: { attester: OURS } });
    expect(await record(v2(REAL))).toMatchObject({
      status: "found",
      record: { attester: TELEGRAM },
    });
    expect(await record("ab".repeat(32))).toEqual({ status: "none" });
    expect(asked).toHaveLength(6);
    for (const identifier of [v1(DEMO), v2(REAL), "ab".repeat(32)]) {
      expect(asked).toContainEqual([OURS, identifier]);
      expect(asked).toContainEqual([TELEGRAM, identifier]);
    }
  });

  // An app without a directory of its own asks for both identifiers of a real number, and takes
  // what it is given. So it is not left to the app to notice whose word it was.
  it("gives our record for a made-up number only", { timeout: 60_000 }, async () => {
    const { asked } = directory([
      // Such as a link from before the contract, or one that somebody made with our key.
      { by: OURS, identifier: v1(REAL) },
      { by: OURS, identifier: v2(REAL) },
      { by: OURS, identifier: v1("+12125550124"), says: EXPIRED },
      { by: OURS, identifier: v1(DEMO), says: EXPIRED },
    ]);
    expect(await record(v1(REAL))).toEqual({ status: "none" });
    expect(await record(v2(REAL))).toEqual({ status: "none" });
    expect(await record(v1("+12125550124"))).toEqual({ status: "none" });
    expect(await record(v1(DEMO))).toMatchObject({ status: "expired" });
    expect(asked).toHaveLength(8);
  });

  it("never puts our word in the place of the contract's", async () => {
    const identifier = v2(REAL);
    const ours = { by: OURS, identifier, says: found(OURS, Keypair.random().publicKey()) };
    directory([ours, { by: TELEGRAM, identifier }]);
    expect(await record(identifier)).toMatchObject({ record: { owner, attester: TELEGRAM } });

    directory([ours, { by: TELEGRAM, identifier, says: EXPIRED }]);
    expect(await record(identifier)).toMatchObject({ status: "expired" });

    // The contract's records could not be read: then nobody knows, and ours is no answer.
    directory([ours, { by: TELEGRAM, identifier, says: { error: "HostError: no answer" } }]);
    expect((await call(`/v1/records/${identifier}`)).status).toBe(503);
  });
});

describe("the practice contract, whose key everybody knows", () => {
  const PRACTICE = contract(9);
  const practising: Settings = { ...settings, PRACTICE_ATTESTER: PRACTICE };
  /**
   * Where that contract is named, REAL is a practice number. The one after the last of them
   * stands in for a real one then. It is worked out, because it is not kept for fiction.
   */
  const OUTSIDE = `+${Number(PRACTICE_RANGE.last) + 1}`;
  const thief = Keypair.random().publicKey();
  // What somebody can have it say: that every number is theirs, under every identifier.
  const lies: Entry[] = [REAL, OUTSIDE, DEMO]
    .flatMap((number) => [v1(number), v2(number)])
    .map((identifier) => ({ by: PRACTICE, identifier, says: found(PRACTICE, thief) }));
  const truth: Entry[] = [
    { by: TELEGRAM, identifier: v2(REAL) },
    { by: TELEGRAM, identifier: v2(OUTSIDE) },
    { by: OURS, identifier: v1(DEMO) },
  ];

  it("is asked for a practice number, and for no other one", async () => {
    const { asked } = directory([...lies, ...truth]);
    const answers = [REAL, OUTSIDE, DEMO].map((number) => lookup(number, practising));
    expect(await Promise.all(answers)).toMatchObject([
      { record: { owner: thief, attester: PRACTICE } },
      { record: { owner, attester: TELEGRAM } },
      { record: { owner, attester: OURS } },
    ]);
    expect(asked).toHaveLength(3);
    expect(asked).toContainEqual([PRACTICE, v2(REAL)]);
    expect(asked).toContainEqual([TELEGRAM, v2(OUTSIDE)]);
    expect(asked).toContainEqual([OURS, v1(DEMO)]);
  });

  it("is asked by identifier only when that is one of a practice number", async () => {
    const { asked } = directory([...lies, ...truth]);
    expect(await record(v2(REAL), practising)).toMatchObject({ record: { attester: PRACTICE } });
    expect(asked).toEqual([[PRACTICE, v2(REAL)]]);

    asked.length = 0;
    const real = await record(v2(OUTSIDE), practising);
    expect(real).toMatchObject({ record: { owner, attester: TELEGRAM } });
    expect(await record(v1(DEMO), practising)).toMatchObject({ record: { attester: OURS } });
    expect(asked.map(([by]) => by)).not.toContain(PRACTICE);
    // The same answers as from a host that has never heard of a practice contract.
    expect(await record(v2(OUTSIDE))).toEqual(real);
  });

  it("finds nobody for a number that only it knows", { timeout: 60_000 }, async () => {
    directory(lies);
    expect(await lookup(OUTSIDE, practising)).toEqual({ status: "none" });
    expect(await lookup(DEMO, practising)).toEqual({ status: "none" });
    for (const identifier of [v1(OUTSIDE), v2(OUTSIDE), v1(DEMO), v2(DEMO), v1(REAL)]) {
      expect(await record(identifier, practising)).toEqual({ status: "none" });
    }
    // Nor does a host that does not name it, for a practice number either.
    expect(await lookup(REAL)).toEqual({ status: "none" });
    expect(await record(v2(REAL))).toEqual({ status: "none" });
  });

  it("alone speaks for a practice number: no other word takes the place of its own", async () => {
    directory([
      { by: TELEGRAM, identifier: v2(REAL) },
      { by: OURS, identifier: v2(REAL) },
    ]);
    expect(await lookup(REAL, practising)).toEqual({ status: "none" });
    expect(await record(v2(REAL), practising)).toEqual({ status: "none" });
  });

  it("is named on /health where there is one", async () => {
    const health = async (of: Settings) => (await call("/health", undefined, of)).json();
    expect(await health(practising)).toMatchObject({ telegram: TELEGRAM, practice: PRACTICE });
    expect(await health(settings)).not.toHaveProperty("practice");
  });

  it("stops everything when its address is wrong, or is that of the contract for real numbers", () => {
    for (const wrong of ["no contract", OURS, PRACTICE.toLowerCase(), `${PRACTICE}A`, TELEGRAM]) {
      expect(chainOf({ ...settings, PRACTICE_ATTESTER: wrong }), wrong).toBeNull();
    }
    expect(chainOf(practising)?.practice).toEqual({
      contractId: PRACTICE,
      app: "",
      insteadOf: OURS,
    });
    expect(chainOf(settings)?.practice).toBeNull();
  });
});

describe("the contract for real numbers", () => {
  it("is named on /health, next to the attester", async () => {
    expect(await (await call("/health")).json()).toMatchObject({
      store: "stellar",
      attester: OURS,
      telegram: TELEGRAM,
    });
  });

  it("changes nothing where there is none: the attester's word is for every number", async () => {
    const without = { ...settings, TELEGRAM_ATTESTER: "" };
    const { asked } = directory([{ by: OURS, identifier: v1(REAL) }]);
    expect(await lookup(REAL, without)).toMatchObject({ record: { attester: OURS } });
    expect(await record(v1(REAL), without)).toMatchObject({ record: { attester: OURS } });
    expect(asked).toEqual(Array(2).fill([OURS, v1(REAL)]));
    expect(await (await call("/health", undefined, without)).json()).not.toHaveProperty("telegram");
  });

  it("stops everything when its address is wrong, instead of bringing our word back", () => {
    for (const wrong of ["no contract", OURS, TELEGRAM.toLowerCase(), `${TELEGRAM}A`]) {
      expect(chainOf({ ...settings, TELEGRAM_ATTESTER: wrong }), wrong).toBeNull();
    }
    expect(chainOf(settings)).toMatchObject({ attester: OURS });
  });
});
