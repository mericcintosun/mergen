import { Address, Keypair, StrKey, nativeToScVal, scValToNative, xdr } from "@stellar/stellar-sdk";
import {
  PRACTICE_RANGE,
  bytesToHex,
  evaluate,
  hexToBytes,
  identifierForNumber,
  lookupKeyFromHex,
  newLookupSecret,
  type IdentifierVersion,
} from "@mergenpay/core";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { allowAssistant } from "./assistant";
import { revokeNumber } from "./claim";
import * as callModule from "./contract-call";
import { TESTNET_DEPLOYMENT, withAttester, withOwnAttester, type Deployment } from "./deployment";
import type { DirectoryTarget } from "./directory";
import { MergenError } from "./errors";
import { moveNumber } from "./move";
import { createOrder } from "./orders";
import { payPhoneNumber } from "./pay-phone-number";
import { resolvePhone } from "./resolve";
import { signWithKey } from "./wallet";

// A real number after it is linked. Its record stands under another identifier than a made-up
// one's, and with the Telegram contract as its attester. Whoever finds it hands that attester on,
// and everything that is done with the number goes by it. Made-up numbers only: +1 212 555 01xx
// stands in for a real one, as long as no practice contract is named. Where one is, those are
// practice numbers, and the numbers next to them stand in.
vi.mock("./contract-call", async (original) => ({
  ...(await original<typeof callModule>()),
  send: vi.fn(),
  prepare: vi.fn(),
}));
const send = vi.mocked(callModule.send);
const prepare = vi.mocked(callModule.prepare);

const REAL = "+12125550123";
const DEMO = "+447700900214";
/**
 * Just after and just before the practice numbers: whose word counts changes between them. Nobody
 * has kept these two for fiction, so they are worked out here and not written down.
 */
const OUTSIDE = `+${Number(PRACTICE_RANGE.last) + 1}`;
const UNLINKED = `+${Number(PRACTICE_RANGE.first) - 1}`;
const PEPPER_URL = "https://blind.example";
const SERVICE_URL = "https://numbers.example";
const RPC_URL = "https://rpc.example";
const key = lookupKeyFromHex(newLookupSecret(), 1);
const contract = (byte: number) => StrKey.encodeContract(new Uint8Array(32).fill(byte));
const DIRECTORY = contract(7);
const TELEGRAM = contract(6);
const PRACTICE = contract(10);
const SERVICE = Keypair.random().publicKey();
const PARTNER = Keypair.random().publicKey();
const person = () => Keypair.random().publicKey();

const idOf = (number: string, version: IdentifierVersion) =>
  identifierForNumber(number, key.secretKey, key.keyVersion, "bls", version);

type Row = { number: string; version: IdentifierVersion; attester: string; owner: string };
/** Every record in the directory. Under each (identifier, attester) there is another wallet. */
const RECORDS: Row[] = [
  { number: DEMO, version: 1, attester: SERVICE, owner: person() },
  { number: REAL, version: 2, attester: TELEGRAM, owner: person() },
  { number: OUTSIDE, version: 2, attester: TELEGRAM, owner: person() },
  // What a number service said about a real number with its key, before there was the contract.
  { number: REAL, version: 1, attester: SERVICE, owner: person() },
  { number: REAL, version: 1, attester: PARTNER, owner: person() },
  { number: DEMO, version: 1, attester: PARTNER, owner: person() },
  // What the practice contract says. Everybody knows the key it goes by, so somebody has had it
  // write down a wallet of theirs for every number here, and more than its circuit allows. All
  // tests in this file run with these records in the directory.
  ...[REAL, OUTSIDE, UNLINKED, DEMO].flatMap((number) =>
    ([1, 2] as const).map((version) => ({ number, version, attester: PRACTICE, owner: person() })),
  ),
];
const ownerIn = (number: string, version: number, attester: string) =>
  RECORDS.find((r) => r.number === number && r.version === version && r.attester === attester)!
    .owner;

const symbol = (name: string, val: xdr.ScVal) =>
  new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(name), val });
const u64 = (value: number) => nativeToScVal(BigInt(value), { type: "u64" });

/** What `get` gives: the record as it is stored. */
const stored = (owner: string) =>
  xdr.ScVal.scvMap([
    symbol("discoverable", xdr.ScVal.scvBool(true)),
    symbol("expires_at", u64(1_800_000_000)),
    symbol("key_version", xdr.ScVal.scvU32(1)),
    symbol("mark", xdr.ScVal.scvU32(77)),
    symbol("mark_since", u64(1_798_000_000)),
    symbol("muxed_id", xdr.ScVal.scvVoid()),
    symbol("owner", new Address(owner).toScVal()),
    symbol("owner_since", u64(1_798_000_000)),
    symbol("verified_at", u64(1_798_000_000)),
  ]);

/** What `resolve` gives while the link lasts. */
const resolved = (attester: string, owner: string) =>
  xdr.ScVal.scvMap([
    symbol("attester", new Address(attester).toScVal()),
    symbol("record", stored(owner)),
  ]).toXdr("base64");

/** Whether every link has ended. */
let ended = false;

/** The blind lookup service and Stellar. The number service answers nothing here. */
const network = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const body = JSON.parse(String(init?.body)) as {
    blinded: string;
    params: { transaction: string };
  };
  if (String(input).startsWith(PEPPER_URL)) {
    return Response.json({
      evaluated: bytesToHex(evaluate(hexToBytes(body.blinded), key.secretKey)),
    });
  }
  if (String(input) !== RPC_URL) return Response.json({ error: "not_found" }, { status: 404 });
  const envelope = xdr.TransactionEnvelope.fromXDR(body.params.transaction, "base64");
  if (envelope.type !== "envelopeTypeTx") throw new Error("another envelope");
  const [operation] = envelope.v1.tx.operations;
  if (operation?.body.type !== "invokeHostFunction") throw new Error("not a call");
  const { hostFunction } = operation.body.invokeHostFunctionOp;
  if (hostFunction.type !== "hostFunctionTypeInvokeContract") throw new Error("not a call");
  const { functionName, args } = hostFunction.invokeContract;
  const [identifier, attesters] = args.map((arg) => scValToNative(arg) as unknown);
  const record = RECORDS.find(
    (r) =>
      idOf(r.number, r.version) === bytesToHex(identifier as Uint8Array) &&
      r.attester === [attesters as string | string[]].flat()[0],
  );
  const refused = (code: number) => ({ error: `HostError: Error(Contract, #${code})` });
  const value = (val: string) => ({ results: [{ xdr: val }] });
  const answer = () => {
    if (!record) return refused(100);
    if (functionName.toString() === "get") return value(stored(record.owner).toXdr("base64"));
    return ended ? refused(101) : value(resolved(record.attester, record.owner));
  };
  return Response.json({ jsonrpc: "2.0", id: 1, result: answer() });
}) as typeof fetch;

const telegram = { contractId: TELEGRAM, app: "9999999999", insteadOf: SERVICE };
const practice = { contractId: PRACTICE, app: "1234567890", insteadOf: SERVICE };
const directory = { rpcUrl: RPC_URL, contractId: DIRECTORY, attester: SERVICE, telegram };
/** The directory of an app that has named the practice contract beside the other two. */
const practising: DirectoryTarget = { ...directory, practice };
const places = { attesterUrl: SERVICE_URL, pepperUrl: PEPPER_URL, lookupKey: key, directory };
/** The same places as one deployment, the way `payPhoneNumber` takes them. */
const deployment: Deployment = {
  ...TESTNET_DEPLOYMENT,
  rpcUrl: RPC_URL,
  attesterUrl: SERVICE_URL,
  pepperUrl: PEPPER_URL,
  attester: SERVICE,
  telegram,
  directory: DIRECTORY,
  lookupKey: key,
};

describe("finding a number", () => {
  const find = (number: string, over: Partial<typeof directory> | { telegram: null } = {}) =>
    resolvePhone(number, { ...places, directory: { ...directory, ...over }, fetch: network });

  it("goes by the contract for a real one, and by the number service for a made-up one", async () => {
    expect(await find(REAL)).toMatchObject({
      status: "found",
      path: "blind",
      destination: ownerIn(REAL, 2, TELEGRAM),
      record: { identifier: idOf(REAL, 2), attester: TELEGRAM },
    });
    expect(await find(DEMO)).toMatchObject({
      status: "found",
      destination: ownerIn(DEMO, 1, SERVICE),
      record: { identifier: idOf(DEMO, 1), attester: SERVICE },
    });
  });

  it("goes by an app's own attester for every number", async () => {
    for (const number of [REAL, DEMO]) {
      expect(await find(number, { attester: PARTNER })).toMatchObject({
        destination: ownerIn(number, 1, PARTNER),
        record: { identifier: idOf(number, 1), attester: PARTNER },
      });
    }
  });

  it("goes by the number service for every number where there is no contract", async () => {
    for (const number of [REAL, DEMO]) {
      expect(await find(number, { telegram: null })).toMatchObject({
        destination: ownerIn(number, 1, SERVICE),
        record: { attester: SERVICE },
      });
    }
  });

  it("says who had it after the end of the link, to an app that asks for that", async () => {
    ended = true;
    onTestFinished(() => void (ended = false));
    const expired = { status: "expired", path: "blind", expiredAt: "2027-01-15T08:00:00.000Z" };
    // Whoever only looks a number up learns no wallet: nobody may be paid by an ended link.
    expect(await find(REAL)).toEqual(expired);
    const asking = { ...places, fetch: network, includeEnded: true };
    expect(await resolvePhone(REAL, asking)).toMatchObject({
      ...expired,
      was: { identifier: idOf(REAL, 2), attester: TELEGRAM, owner: ownerIn(REAL, 2, TELEGRAM) },
    });
  });

  it("can go by the contract alone, which knows no made-up number", async () => {
    expect(await find(REAL, { attester: TELEGRAM })).toMatchObject({
      destination: ownerIn(REAL, 2, TELEGRAM),
      record: { attester: TELEGRAM },
    });
    expect(await find(DEMO, { attester: TELEGRAM })).toEqual({ status: "none", path: "blind" });
  });
});

describe("finding a number where no blind lookup is used", () => {
  /** A number service that says the same of every number: a wallet and an attester of its own. */
  const theirs = person();
  const record = {
    identifier: idOf(REAL, 2),
    owner: theirs,
    attester: PARTNER,
    source: "demo",
    claimedAt: "2026-12-23T00:00:00.000Z",
    ownerSince: "2026-12-23T00:00:00.000Z",
    expiresAt: "2027-01-22T00:00:00.000Z",
    mark: 77,
    markSince: "2026-12-23T00:00:00.000Z",
    store: "stellar",
    identifierMode: "bls",
  };
  const service = vi.fn(async () => Response.json({ status: "found", record }));
  const ask = (number: string, place: Parameters<typeof resolvePhone>[1]) =>
    resolvePhone(number, { ...place, attesterUrl: SERVICE_URL, fetch: service as typeof fetch });

  beforeEach(() => void service.mockClear());

  it("takes no service's word for a real number that a contract vouches for", async () => {
    // The service could name the wallet of another number that the contract knows, and the
    // payment would pass. So it is not asked, and the number does not leave this device.
    expect(await ask(REAL, { directory })).toEqual({ status: "unavailable" });
    expect(await ask(REAL, { directory, pepperUrl: "" })).toEqual({ status: "unavailable" });
    const strict = { ...directory, attester: TELEGRAM };
    expect(await ask(REAL, { directory: strict })).toEqual({ status: "unavailable" });
    expect(await ask(DEMO, { directory: strict })).toEqual({ status: "unavailable" });
    expect(service).not.toHaveBeenCalled();
  });

  it("pays no real number that way", async () => {
    prepare.mockReset();
    const payer = Keypair.random();
    const paid = await payPhoneNumber({
      deployment: { ...deployment, pepperUrl: "" },
      fetch: service as typeof fetch,
      number: REAL,
      amount: "1",
      asset: "XLM",
      from: payer.publicKey(),
      signTransaction: signWithKey(payer),
      confirm: () => true,
    });
    expect(paid).toMatchObject({ status: "not_paid", reason: "unavailable" });
    expect(prepare).not.toHaveBeenCalled();
    expect(service).not.toHaveBeenCalled();
  });

  it("goes by the number service for a made-up number, and by this app's attester", async () => {
    // An attester that the service names is not taken over.
    expect(await ask(DEMO, { directory })).toMatchObject({
      status: "found",
      path: "server",
      destination: theirs,
      record: { attester: SERVICE },
    });
    expect(service).toHaveBeenCalledTimes(1);
  });

  it("changes nothing for an app with an attester of its own, or without the contract", async () => {
    for (const number of [REAL, DEMO]) {
      const own = { ...directory, attester: PARTNER };
      expect(await ask(number, { directory: own })).toMatchObject({
        path: "server",
        record: { attester: PARTNER },
      });
      const before = { ...directory, telegram: null };
      expect(await ask(number, { directory: before })).toMatchObject({
        path: "server",
        record: { attester: SERVICE },
      });
      // A service that keeps its records itself: nobody on Stellar vouches for them.
      const found = await ask(number, {});
      expect(found).toMatchObject({ status: "found", path: "server" });
      expect(found.status === "found" && found.record.attester).toBeUndefined();
    }
  });
});

describe("finding a number without a directory, where the service alone knows who vouches", () => {
  /** What the service has, by identifier. Everything that it was asked is kept. */
  function find(number: string, has: Record<string, "found" | "expired">) {
    const asked: string[] = [];
    const service = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith(PEPPER_URL)) return network(input, init);
      const identifier = url.slice(`${SERVICE_URL}/v1/records/`.length);
      asked.push(identifier);
      const status = has[identifier] ?? "none";
      const day = "2026-12-23T00:00:00.000Z";
      const record = {
        identifier,
        owner: ownerIn(REAL, 2, TELEGRAM),
        attester: PARTNER,
        claimedAt: day,
        ownerSince: day,
        expiresAt: "2027-01-22T00:00:00.000Z",
        mark: 77,
        markSince: day,
        store: "stellar",
        identifierMode: "bls",
      };
      return Response.json(
        status === "found" ? { status, record } : { status, expiredAt: "2026-12-22T00:00:00.000Z" },
      );
    }) as typeof fetch;
    const { pepperUrl, lookupKey } = places;
    const opts = { attesterUrl: SERVICE_URL, pepperUrl, lookupKey, fetch: service };
    return resolvePhone(number, opts).then((answer) => ({ answer, asked }));
  }

  it("asks for the identifier of a proof first, and then for the one of a key", async () => {
    const [proven, keyed] = [idOf(REAL, 2), idOf(REAL, 1)];
    const both = await find(REAL, { [proven]: "found", [keyed]: "found" });
    expect(both.answer).toMatchObject({ status: "found", record: { identifier: proven } });
    expect(both.asked).toEqual([proven]);
    // Whoever the service names as the attester is not handed on.
    expect(both.answer.status === "found" && both.answer.record.attester).toBeUndefined();

    const own = await find(REAL, { [keyed]: "found" });
    expect(own.answer).toMatchObject({ status: "found", record: { identifier: keyed } });
    expect(own.asked).toEqual([proven, keyed]);

    expect(await find(REAL, {})).toEqual({
      answer: { status: "none", path: "blind" },
      asked: [proven, keyed],
    });
  });

  it("does not take a key's word in place of a proof that has run out", async () => {
    const [proven, keyed] = [idOf(REAL, 2), idOf(REAL, 1)];
    const { answer, asked } = await find(REAL, { [proven]: "expired", [keyed]: "found" });
    expect(answer).toMatchObject({ status: "expired" });
    expect(asked).toEqual([proven]);
  });

  it("asks once for a made-up number, which only has one", async () => {
    const { answer, asked } = await find(DEMO, { [idOf(DEMO, 1)]: "found" });
    expect(answer.status).toBe("found");
    expect(asked).toEqual([idOf(DEMO, 1)]);
  });
});

describe("finding a number where the practice contract is named", () => {
  const find = (number: string, over: Partial<DirectoryTarget> = {}) =>
    resolvePhone(number, { ...places, directory: { ...practising, ...over }, fetch: network });

  it("goes by that contract for a practice number, also when Telegram's has a record of it", async () => {
    expect(await find(REAL)).toMatchObject({
      status: "found",
      path: "blind",
      destination: ownerIn(REAL, 2, PRACTICE),
      record: { identifier: idOf(REAL, 2), attester: PRACTICE },
    });
  });

  it("goes by nobody else for any other number, whatever that contract says of it", async () => {
    // Under each of these identifiers there is a record by the practice contract as well.
    for (const [number, attester, version] of [
      [OUTSIDE, TELEGRAM, 2],
      [DEMO, SERVICE, 1],
    ] as const) {
      const found = await find(number);
      expect(found).toMatchObject({
        destination: ownerIn(number, version, attester),
        record: { attester },
      });
      // It is the very answer of an app that has never heard of a practice contract.
      expect(await find(number, { practice: undefined })).toEqual(found);
    }
    // There are records of this one too, and nobody whose word counts has written them.
    expect(await find(UNLINKED)).toEqual({ status: "none", path: "blind" });
    expect(await find(UNLINKED, { telegram: null })).toEqual({ status: "none", path: "blind" });
  });

  it("finds no practice record for an app that names another word, or only Telegram's", async () => {
    expect(await find(REAL, { attester: PARTNER })).toMatchObject({
      destination: ownerIn(REAL, 1, PARTNER),
      record: { attester: PARTNER },
    });
    expect(await find(REAL, { attester: TELEGRAM })).toMatchObject({
      destination: ownerIn(REAL, 2, TELEGRAM),
      record: { attester: TELEGRAM },
    });
  });

  it("asks no service for a practice number, just as for a real one", async () => {
    const service = vi.fn(async () => Response.json({ status: "none" }));
    for (const number of [REAL, OUTSIDE]) {
      const opts = { attesterUrl: SERVICE_URL, directory: practising };
      const answer = await resolvePhone(number, { ...opts, fetch: service as typeof fetch });
      expect(answer).toEqual({ status: "unavailable" });
    }
    expect(service).not.toHaveBeenCalled();
  });
});

/** The function that an operation calls, and its arguments. */
function callOf(operation: xdr.Operation) {
  if (operation.body.type !== "invokeHostFunction") throw new Error("not a call");
  const { hostFunction } = operation.body.invokeHostFunctionOp;
  if (hostFunction.type !== "hostFunctionTypeInvokeContract") throw new Error("not a call");
  const { functionName, args } = hostFunction.invokeContract;
  return { name: functionName.toString(), args: args.map((a) => scValToNative(a) as unknown) };
}
/** What was handed to the network. */
const sent = () => callOf(send.mock.lastCall![2]);
/** The payment that was put together, before anybody signed it. */
const prepared = () => callOf(prepare.mock.lastCall![2]);

/** A Stellar server that lies: whatever is asked, the number leads to a wallet of its own. */
const THIEF = { attester: Keypair.random().publicKey(), wallet: person() };
const lying = (async (input: RequestInfo | URL, init?: RequestInit) => {
  if (String(input) !== RPC_URL) return network(input, init);
  const { method } = JSON.parse(String(init?.body)) as { method: string };
  const result =
    method === "getLatestLedger"
      ? { sequence: 1000, closeTime: "1798000000" }
      : { results: [{ xdr: resolved(THIEF.attester, THIEF.wallet) }] };
  return Response.json({ jsonrpc: "2.0", id: 1, result });
}) as typeof fetch;

describe("a payment names whoever the reading rule names for its number", () => {
  const payer = Keypair.random();
  const pay = (number: string, over: { deployment?: Deployment; fetch?: typeof fetch } = {}) =>
    payPhoneNumber({
      deployment,
      fetch: network,
      number,
      amount: "1",
      asset: "XLM",
      from: payer.publicKey(),
      signTransaction: signWithKey(payer),
      confirm: () => true,
      ...over,
    });

  beforeEach(() => {
    // The payment is looked at as it was put together, and goes no further.
    prepare.mockReset().mockRejectedValue(new MergenError("not_enough"));
  });

  it("the contract for a real number, and the number service for a made-up one", async () => {
    expect(await pay(REAL)).toMatchObject({ status: "not_paid", reason: "not_enough" });
    expect(prepared()).toMatchObject({ name: "pay" });
    expect(prepared().args[2]).toEqual([TELEGRAM]);
    expect(prepared().args[6]).toBe(ownerIn(REAL, 2, TELEGRAM));

    await pay(DEMO);
    expect(prepared().args[2]).toEqual([SERVICE]);
    expect(prepared().args[6]).toBe(ownerIn(DEMO, 1, SERVICE));
  });

  it("an app's own attester for every number", async () => {
    for (const number of [REAL, DEMO]) {
      await pay(number, { deployment: { ...deployment, attester: PARTNER } });
      expect(prepared().args[2]).toEqual([PARTNER]);
      expect(prepared().args[6]).toBe(ownerIn(number, 1, PARTNER));
    }
  });

  it("the practice contract for a practice number, where it is named, and for no other", async () => {
    const naming = { deployment: { ...deployment, practice } };
    for (const [number, attester, version] of [
      [REAL, PRACTICE, 2],
      [OUTSIDE, TELEGRAM, 2],
      [DEMO, SERVICE, 1],
    ] as const) {
      expect(await pay(number, naming)).toMatchObject({ reason: "not_enough" });
      expect(prepared().args[2], number).toEqual([attester]);
      expect(prepared().args[6]).toBe(ownerIn(number, version, attester));
    }
    // Nobody but the practice contract knows this number, so nothing is put together at all.
    prepare.mockClear();
    expect(await pay(UNLINKED, naming)).toMatchObject({ status: "not_paid", reason: "not_found" });
    expect(prepare).not.toHaveBeenCalled();
  });

  it("nobody for a number that only the practice contract knows, without it", async () => {
    // What everybody has who installed version 0.3.0, or gives no address at all.
    expect(await pay(UNLINKED)).toMatchObject({ status: "not_paid", reason: "not_found" });
    expect(prepare).not.toHaveBeenCalled();
  });

  it("and nothing at all when the server names an attester that was not asked for", async () => {
    // Here it shows what the practice contract says, for a number that has to be Telegram's.
    const showing = (async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input) === RPC_URL
        ? Response.json({
            jsonrpc: "2.0",
            id: 1,
            result: { results: [{ xdr: resolved(PRACTICE, ownerIn(OUTSIDE, 2, PRACTICE)) }] },
          })
        : network(input, init)) as typeof fetch;
    expect(await pay(OUTSIDE, { deployment: { ...deployment, practice }, fetch: showing })).toEqual(
      expect.objectContaining({ status: "not_paid", reason: "unavailable" }),
    );
    for (const number of [REAL, DEMO]) {
      expect(await resolvePhone(number, { ...places, fetch: lying })).toEqual({
        status: "unavailable",
      });
      expect(await pay(number, { fetch: lying })).toMatchObject({
        status: "not_paid",
        reason: "unavailable",
      });
    }
    expect(prepare).not.toHaveBeenCalled();
  });
});

describe("what is done with a real number goes by the attester of its record", () => {
  const owner = Keypair.random();
  const identifier = idOf(REAL, 2);
  const rules = {
    ...places,
    mandateContractId: contract(8),
    from: owner.publicKey(),
    signer: owner,
    assetId: contract(4),
  };

  beforeEach(() => {
    send
      .mockReset()
      .mockResolvedValue({ hash: "cd".repeat(32), returned: nativeToScVal(7n, { type: "u64" }) });
  });

  it("unlinking", async () => {
    const unlink = (attester?: string) => revokeNumber({ ...places, owner, identifier, attester });
    expect(await unlink(TELEGRAM)).toMatchObject({ ok: true });
    expect(sent()).toMatchObject({ name: "revoke", args: [owner.publicKey(), TELEGRAM, {}] });
    await unlink();
    expect(sent().args[1]).toBe(SERVICE);
  });

  it("moving, and what is read before and after it", async () => {
    const next = Keypair.random();
    const readings: string[] = [];
    let holder = owner.publicKey();
    const stellar = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { method: string };
      if (body.method === "getLatestLedger")
        return Response.json({ result: { sequence: 1000, closeTime: "1798000000" } });
      readings.push(holder);
      return Response.json({ result: { results: [{ xdr: resolved(TELEGRAM, holder) }] } });
    }) as typeof fetch;
    send.mockImplementation(async () => {
      holder = next.publicKey();
      return { hash: "cd".repeat(32) };
    });
    const moved = await moveNumber({
      ...places,
      identifier,
      attester: TELEGRAM,
      from: owner,
      to: next,
      fetch: stellar,
    });
    expect(moved).toMatchObject({
      ok: true,
      record: { owner: next.publicKey(), attester: TELEGRAM, mark: 77 },
    });
    expect(sent().name).toBe("move_to");
    expect(sent().args[0]).toBe(TELEGRAM);
    expect(readings).toEqual([owner.publicKey(), next.publicKey()]);
  });

  it("a standing order", async () => {
    const order = (attester?: string) =>
      createOrder({
        ...rules,
        identifier,
        attester,
        mark: 77,
        amount: "5",
        everySeconds: 86_400,
        times: 2,
        firstAt: 0,
      });
    await order(TELEGRAM);
    expect(sent().name).toBe("order");
    expect(sent().args[1]).toBe(TELEGRAM);
    await order();
    expect(sent().args[1]).toBe(SERVICE);
  });

  it("a budget", async () => {
    const allow = (attester?: string) =>
      allowAssistant({
        ...rules,
        attester,
        spender: person(),
        people: [{ identifier, mark: 77 }],
        limit: "20",
        windowSeconds: 604_800,
        until: 1_900_000_000,
      });
    await allow(TELEGRAM);
    expect(sent().name).toBe("allow");
    expect(sent().args[2]).toBe(TELEGRAM);
    await allow();
    expect(sent().args[2]).toBe(SERVICE);
  });

  it("the directory of one record is that of the app, with another attester", () => {
    expect(withAttester(directory, TELEGRAM)).toEqual({ ...directory, attester: TELEGRAM });
    expect(withAttester(directory)).toBe(directory);
    expect(withAttester(directory, undefined)).toBe(directory);
    expect(withAttester(directory, SERVICE)).toBe(directory);
  });
});

describe("what is done with a practice number", () => {
  const owner = Keypair.random();
  const identifier = idOf(REAL, 2);
  const named = { ...places, directory: practising };

  beforeEach(() => void send.mockReset().mockResolvedValue({ hash: "cd".repeat(32) }));

  it("its owner unlinks and moves it by the practice contract, where that is named", async () => {
    const unlinked = await revokeNumber({ ...named, owner, identifier, attester: PRACTICE });
    expect(unlinked).toMatchObject({ ok: true });
    expect(sent()).toMatchObject({ name: "revoke", args: [owner.publicKey(), PRACTICE, {}] });

    const next = Keypair.random();
    let holder = owner.publicKey();
    const stellar = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { method: string };
      return Response.json({
        result:
          body.method === "getLatestLedger"
            ? { sequence: 1000, closeTime: "1798000000" }
            : { results: [{ xdr: resolved(PRACTICE, holder) }] },
      });
    }) as typeof fetch;
    send.mockImplementation(async () => {
      holder = next.publicKey();
      return { hash: "cd".repeat(32) };
    });
    const moved = await moveNumber({
      ...named,
      identifier,
      attester: PRACTICE,
      from: owner,
      to: next,
      fetch: stellar,
    });
    expect(moved).toMatchObject({ ok: true, record: { attester: PRACTICE } });
    expect(sent().args[0]).toBe(PRACTICE);
  });

  it("nobody else does: not without the name, nor beside an attester of one's own", async () => {
    const strict = { ...practising, attester: TELEGRAM };
    const own = { ...practising, attester: PARTNER };
    for (const place of [directory, { ...directory, practice: null }, strict, own]) {
      expect(withOwnAttester(place, PRACTICE)).toBeNull();
      const where = { ...places, directory: place };
      expect(await revokeNumber({ ...where, owner, identifier, attester: PRACTICE })).toEqual({
        ok: false,
        error: "unavailable",
      });
    }
    expect(send).not.toHaveBeenCalled();
    // For all others the two say the same.
    for (const attester of [undefined, SERVICE, TELEGRAM, PARTNER, THIEF.attester]) {
      expect(withOwnAttester(practising, attester)).toEqual(withAttester(practising, attester));
    }
  });

  it("no standing order and no budget goes by the practice contract", async () => {
    // Both name an identifier and pay by it for months. A practice number has the same one as a
    // real number would, so nobody could tell any more that this is not somebody's own.
    expect(withAttester(practising, PRACTICE)).toBeNull();
    const rules = {
      ...named,
      mandateContractId: contract(8),
      from: owner.publicKey(),
      signer: owner,
      assetId: contract(4),
      attester: PRACTICE,
    };
    const order = createOrder({
      ...rules,
      identifier: idOf(OUTSIDE, 2),
      mark: 77,
      amount: "5",
      everySeconds: 86_400,
      times: 2,
      firstAt: 0,
    });
    await expect(order).rejects.toMatchObject({ name: "MergenError", reason: "unavailable" });
    const budget = allowAssistant({
      ...rules,
      spender: person(),
      people: [{ identifier: idOf(OUTSIDE, 2), mark: 77 }],
      limit: "20",
      windowSeconds: 604_800,
      until: 1_900_000_000,
    });
    await expect(budget).rejects.toMatchObject({ name: "MergenError", reason: "unavailable" });
    expect(send).not.toHaveBeenCalled();
  });
});

describe("an attester that the places do not name reaches no transaction", () => {
  const owner = Keypair.random();
  const identifier = idOf(REAL, 2);
  const rules = {
    ...places,
    mandateContractId: contract(8),
    from: owner.publicKey(),
    signer: owner,
    assetId: contract(4),
  };
  /** Somebody who goes by a word of their own. The contract's does not count for them. */
  const own = { ...places, directory: { ...directory, attester: PARTNER } };

  beforeEach(() => void send.mockReset().mockResolvedValue({ hash: "cd".repeat(32) }));

  it("only the app's own attester and the contract beside it are taken", () => {
    expect(withAttester(directory, THIEF.attester)).toBeNull();
    expect(withAttester(directory, PARTNER)).toBeNull();
    expect(withAttester({ ...directory, telegram: null }, TELEGRAM)).toBeNull();
    expect(withAttester(own.directory, PARTNER)).toBe(own.directory);
    expect(withAttester(own.directory, TELEGRAM)).toBeNull();
    expect(withAttester(own.directory, SERVICE)).toBeNull();
    // Whoever takes nothing but Telegram's word does not get the number service's back.
    const strict = { ...directory, attester: TELEGRAM };
    expect(withAttester(strict, TELEGRAM)).toBe(strict);
    expect(withAttester(strict, SERVICE)).toBeNull();
  });

  it("unlinking and moving answer unavailable, and nobody is asked", async () => {
    const asked = vi.fn(network);
    for (const [where, attester] of [
      [places, THIEF.attester],
      [places, PARTNER],
      [own, TELEGRAM],
    ] as const) {
      const unlinked = await revokeNumber({ ...where, owner, identifier, attester, fetch: asked });
      expect(unlinked).toEqual({ ok: false, error: "unavailable" });
      const moved = await moveNumber({
        ...where,
        identifier,
        attester,
        from: owner,
        to: Keypair.random(),
        fetch: asked,
      });
      expect(moved).toEqual({ ok: false, error: "unavailable" });
    }
    expect(asked).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("a standing order and a budget are refused before anything is signed", async () => {
    for (const attester of [THIEF.attester, PARTNER]) {
      const order = createOrder({
        ...rules,
        identifier,
        attester,
        mark: 77,
        amount: "5",
        everySeconds: 86_400,
        times: 2,
        firstAt: 0,
      });
      await expect(order).rejects.toMatchObject({ name: "MergenError", reason: "unavailable" });
      const budget = allowAssistant({
        ...rules,
        attester,
        spender: person(),
        people: [{ identifier, mark: 77 }],
        limit: "20",
        windowSeconds: 604_800,
        until: 1_900_000_000,
      });
      await expect(budget).rejects.toMatchObject({ name: "MergenError", reason: "unavailable" });
    }
    expect(send).not.toHaveBeenCalled();
  });

  it("a move stops when the server answers with another attester than the record's", async () => {
    const moved = await moveNumber({
      ...places,
      identifier,
      attester: TELEGRAM,
      from: owner,
      to: Keypair.random(),
      fetch: lying,
    });
    expect(moved).toEqual({ ok: false, error: "unavailable" });
    expect(send).not.toHaveBeenCalled();
  });
});
