import {
  Address,
  Keypair,
  Networks,
  SorobanDataBuilder,
  StrKey,
  TransactionBuilder,
  hash,
  inspectAuthEntry,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
  type Transaction,
} from "@stellar/stellar-sdk";
import {
  PRACTICE_RANGE,
  TEST_LOOKUP_KEY,
  base64ToBytes,
  bytesToBase64,
  bytesToHex,
  concatBytes,
  evaluate,
  hexToBytes,
  identifierForNumber,
  lookupKeyFromHex,
  newLookupSecret,
  utf8ToBytes,
} from "@mergenpay/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import contractSource from "../../../contracts/telegram-attester/src/lib.rs?raw";
import {
  PRETEND_APP,
  PRETEND_KEY,
  pretendClaims,
  pretendLogin,
  pretendToken,
} from "../../telegram-proof/src/pretend-telegram";
import { TESTNET_DEPLOYMENT, TESTNET_PRACTICE } from "./deployment";
import { accountAt } from "./fake-account";
import type { ContractOwner, Owner } from "./owner";
import { claimProvenNumber, numberInToken, startNumberProof, type MakeProof } from "./proof";

// Linking a real number, from the login to the record, with a pretend Telegram and a stand-in for
// Stellar that keeps what is sent to it. The proof itself is made and checked for real in
// packages/telegram-proof and contracts/telegram-attester. Made-up numbers only (+1 212 555 01xx).

const NUMBER = "+12125550123";
const DIGITS = NUMBER.slice(1);
const PEPPER_URL = "https://blind.example";
const RPC_URL = "https://rpc.example";
const key = lookupKeyFromHex(newLookupSecret(), 1);
const IDENTIFIER = identifierForNumber(NUMBER, key.secretKey, key.keyVersion, "bls", 2);

const contract = (byte: number) => StrKey.encodeContract(new Uint8Array(32).fill(byte));
const DIRECTORY = contract(7);
const PAY = contract(9);
const attester = Keypair.random().publicKey();

/**
 * The contract that the sandbox had on the test network until the evening of 2026-12-23, and
 * what its own `tie(owner)` answered that day for an account and for a contract. The contract
 * that took its place makes these bytes the same way, from its own address. A login word that
 * is made with other bytes is worth nothing to the contract.
 */
const TELEGRAM = "CAOZWYWSYCFBKKRDCLAYENOL45MIOMY63YKZUT22RNLO2X4VCEZGDQ2I";
const TIES = {
  GAHB4NJZPQZ4N74SNJHGTJPOD7LAHBGTEWYDVQEHTTNDB6NFYXJHKPZB:
    "b739bb28e9e9358d60a3620db2051ff79a8867a9bbc775fb947c4d61a3e70ad6",
  CCCYDQJAD2ASYR5LDYQJWHFNWIIWAMBNXJCMNBUYUJCTKA2Q73D76ZSX:
    "fe08026eef691abbd13122577eafe1b052592bd851c1ca1b86670dd53a2e555e",
};

const telegram = { contractId: TELEGRAM, app: PRETEND_APP, insteadOf: attester };
const directory = { rpcUrl: RPC_URL, contractId: DIRECTORY, attester, telegram };
const places = {
  attesterUrl: "https://numbers.example",
  pepperUrl: PEPPER_URL,
  lookupKey: key,
  directory,
  pay: {
    payContractId: PAY,
    assets: [
      { code: "XLM", contractId: contract(3), issuer: null },
      { code: "USDC", contractId: contract(4), issuer: Keypair.random().publicKey() },
    ],
  },
};

/* --------------------------------------------------------------- a stand-in for Stellar */

const NOW = 1_798_000_000;
const DAY = 86_400;
type Held = { owner: string; expiresAt: number };

const stellar = {
  now: NOW,
  sequence: 5000,
  record: null as Held | null,
  /** How many readings after a link still show the ledger before it. */
  behind: 0,
  /** What the simulation of a link answers when Stellar refuses it. */
  refusal: null as { error: string; events?: string[] } | null,
  config: { app: PRETEND_APP, directory: DIRECTORY },
  /** Whom the server names as the attester of a record that it shows. */
  vouchedBy: TELEGRAM,
};
/** Everything that was asked of anybody, in order. */
let asked: { what: string; to: string; body: unknown }[] = [];
/** What happened, in order: the questions, and what the caller was told or asked to do. */
let story: string[] = [];

function callIn(envelope: string) {
  const [operation] = (TransactionBuilder.fromXDR(envelope, Networks.TESTNET) as Transaction)
    .operations;
  if (operation?.type !== "invokeHostFunction") throw new Error("not a call");
  if (operation.func.type !== "hostFunctionTypeInvokeContract") throw new Error("not a call");
  const { contractAddress, functionName, args } = operation.func.invokeContract;
  return {
    contract: Address.fromScAddress(contractAddress).toString(),
    name: functionName.toString(),
    args,
    auth: operation.auth ?? [],
  };
}

const map = (fields: Record<string, xdr.ScVal>) =>
  xdr.ScVal.scvMap(
    Object.entries(fields).map(
      ([name, val]) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(name), val }),
    ),
  );
const address = (text: string) => new Address(text).toScVal();
const u64 = (value: number | string) => nativeToScVal(BigInt(value), { type: "u64" });
const bytes = (value: Uint8Array) => nativeToScVal(value, { type: "bytes" });

const recordVal = ({ owner, expiresAt }: Held) =>
  map({
    attester: address(stellar.vouchedBy),
    record: map({
      discoverable: xdr.ScVal.scvBool(true),
      expires_at: u64(expiresAt),
      key_version: xdr.ScVal.scvU32(1),
      mark: xdr.ScVal.scvU32(77),
      mark_since: u64(NOW),
      muxed_id: xdr.ScVal.scvVoid(),
      owner: address(owner),
      owner_since: u64(NOW),
      verified_at: u64(NOW),
    }),
  });

const answered = (value: xdr.ScVal) => ({
  latestLedger: stellar.sequence,
  minResourceFee: "100",
  transactionData: new SorobanDataBuilder().build().toXDR("base64"),
  results: [{ auth: [], xdr: value.toXdr("base64") }],
  events: [],
});
const refused = (error: string, events: string[] = []) => ({
  latestLedger: stellar.sequence,
  error,
  events,
});

/** The record before the last link, for readers that have not seen it yet. */
let before: Held | null = null;

function simulated(envelope: string) {
  const { name } = callIn(envelope);
  if (name === "config") {
    const { app, directory: vouchesIn } = stellar.config;
    return answered(
      map({ app: u64(app), directory: address(vouchesIn), telegram_key: bytes(PRETEND_KEY) }),
    );
  }
  if (name === "resolve") {
    const seen = stellar.behind-- > 0 ? before : stellar.record;
    return seen ? answered(recordVal(seen)) : refused("HostError: Error(Contract, #100)");
  }
  return stellar.refusal
    ? refused(stellar.refusal.error, stellar.refusal.events)
    : answered(xdr.ScVal.scvVoid());
}

/** The directory writes what a link says. */
function applied(envelope: string) {
  const { args } = callIn(envelope);
  before = stellar.record;
  stellar.record = {
    owner: scValToNative(args[2]!) as string,
    expiresAt: Number(scValToNative(args[5]!)),
  };
  return {
    status: "PENDING",
    hash: "cd".repeat(32),
    latestLedger: stellar.sequence,
    latestLedgerCloseTime: String(stellar.now),
  };
}

const network = vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const to = String(input);
  const body = JSON.parse(String(init?.body)) as {
    blinded: string;
    method: string;
    params: { transaction: string };
  };
  if (to.startsWith(PEPPER_URL)) {
    asked.push({ what: "pepper", to, body });
    story.push("pepper");
    const evaluated = evaluate(hexToBytes(body.blinded), key.secretKey);
    return Response.json({ evaluated: bytesToHex(evaluated) });
  }
  const { method, params } = body;
  const what = method === "simulateTransaction" ? callIn(params.transaction).name : method;
  asked.push({ what, to, body });
  story.push(what);
  const result =
    method === "getLatestLedger"
      ? { sequence: stellar.sequence, closeTime: String(stellar.now) }
      : method === "sendTransaction"
        ? applied(params.transaction)
        : simulated(params.transaction);
  return Response.json({ jsonrpc: "2.0", id: 1, result });
});

const later = globalThis.setTimeout;

beforeEach(() => {
  Object.assign(stellar, { now: NOW, record: null, behind: 0, refusal: null });
  stellar.vouchedBy = TELEGRAM;
  // The SDK remembers the newest ledger that it has seen, so the ledgers go on between tests.
  stellar.sequence += 100;
  stellar.config = { app: PRETEND_APP, directory: DIRECTORY };
  asked = [];
  story = [];
  before = null;
  network.mockClear();
  vi.stubGlobal("fetch", network);
  // The pauses between two looks at a ledger are not worth waiting for here.
  vi.stubGlobal("setTimeout", (run: () => void) => later(run, 0));
  vi.spyOn(rpc.Server.prototype, "getLedgerEntries").mockResolvedValue(accountAt(7));
  vi.spyOn(rpc.Server.prototype, "getTransaction").mockImplementation(
    async () =>
      ({
        status: "SUCCESS",
        latestLedgerCloseTime: stellar.now,
        ledger: stellar.sequence,
      }) as unknown as rpc.Api.GetTransactionResponse,
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/* ------------------------------------------------------------------------- the person */

const wallet = Keypair.random();
const PROOF = new Uint8Array(9_536).fill(5);
const makeProof = vi.fn<MakeProof>(async () => PROOF);

/** Logs in at the pretend Telegram and links, with whatever a test changes on the way. */
async function link(
  over: Partial<Parameters<typeof claimProvenNumber>[0]> & {
    login?: Partial<Parameters<typeof pretendLogin>[0]>;
  } = {},
) {
  const { login, ...changed } = over;
  const owner: Owner = changed.owner ?? wallet;
  const begun = startNumberProof({
    ...places,
    owner: "publicKey" in owner ? owner.publicKey() : owner.address,
  });
  if (!begun) throw new Error("no contract vouches for real numbers here");
  const idToken =
    changed.idToken ??
    (await pretendLogin({ number: NUMBER, nonce: begun.nonce, madeAt: NOW - 20, ...login }));
  const result = await claimProvenNumber({
    ...places,
    owner,
    salt: begun.salt,
    idToken,
    makeProof: (request) => {
      story.push("makeProof");
      return makeProof(request);
    },
    onNumber: (number) => story.push(number),
    fetch: network,
    ...changed,
  });
  return { result, salt: begun.salt, idToken };
}

beforeEach(() => void makeProof.mockReset().mockResolvedValue(PROOF));

/** The link as it was sent, with the contract's approval in it. */
function sentLink() {
  const sent = asked.find(({ what }) => what === "sendTransaction")!;
  const {
    contract: called,
    name,
    args,
    auth,
  } = callIn((sent.body as { params: { transaction: string } }).params.transaction);
  return { called, name, args, auth, approval: auth[1]! };
}

/* ------------------------------------------------------------------------------ tests */

describe("starting a proof", () => {
  it("makes the login's word out of the contract's own tie, for accounts and for contracts", () => {
    for (const [owner, tie] of Object.entries(TIES)) {
      const begun = startNumberProof({ ...places, owner })!;
      expect(begun.clientId).toBe(PRETEND_APP);
      expect(begun.salt).toHaveLength(16);
      expect(begun.nonce).toBe(bytesToHex(hash(concatBytes(hexToBytes(tie), begun.salt))));
    }
    expect(network).not.toHaveBeenCalled();
  });

  it("is another word each time, and for another wallet, network or contract", () => {
    const owner = wallet.publicKey();
    const tieIn = (changed: Partial<typeof directory> & { networkPassphrase?: string }) => {
      vi.spyOn(crypto, "getRandomValues").mockImplementation((array) => array);
      const begun = startNumberProof({ ...places, directory: { ...directory, ...changed }, owner });
      vi.mocked(crypto.getRandomValues).mockRestore();
      return begun!.nonce;
    };
    const elsewhere = { telegram: { ...telegram, contractId: contract(8) } };
    const words = [
      startNumberProof({ ...places, owner })!.nonce,
      startNumberProof({ ...places, owner })!.nonce,
      tieIn({}),
      tieIn({ networkPassphrase: Networks.PUBLIC }),
      tieIn(elsewhere),
    ];
    expect(new Set(words).size).toBe(words.length);
    expect(tieIn({ networkPassphrase: Networks.TESTNET })).toBe(tieIn({}));
  });

  it("is null where no contract vouches for real numbers", () => {
    const owner = wallet.publicKey();
    const without = { ...directory, telegram: null };
    expect(startNumberProof({ ...places, directory: without, owner })).toBeNull();
    // Somebody who goes by an attester of their own does not go by this contract.
    const own = { ...directory, attester: Keypair.random().publicKey() };
    expect(startNumberProof({ ...places, directory: own, owner })).toBeNull();
    expect(startNumberProof({ attesterUrl: "https://numbers.example", owner })).toBeNull();
  });

  it("is null when the places are given by hand and name no lookup key", () => {
    // Left out, the key would be the published test one. An identifier that is made with it
    // stays on the ledger for good, and everybody could work out the number behind it.
    const owner = wallet.publicKey();
    const { lookupKey, ...byHand } = places;
    expect(startNumberProof({ ...byHand, owner })).toBeNull();
    expect(startNumberProof({ ...byHand, lookupKey, owner })).not.toBeNull();
    // Whoever names the published key means it. The sandbox does, with its pretend Telegram.
    expect(startNumberProof({ ...byHand, lookupKey: TEST_LOOKUP_KEY, owner })).not.toBeNull();
    // A deployment as a whole brings its own key.
    expect(startNumberProof({ deployment: TESTNET_DEPLOYMENT, owner })).not.toBeNull();
    expect(startNumberProof({ owner })).not.toBeNull();
    expect(network).not.toHaveBeenCalled();
  });
});

describe("linking a real number", () => {
  it("asks, shows the number, has the proof made, sends and reads back, in this order", async () => {
    const { result } = await link();
    expect(result).toMatchObject({
      ok: true,
      number: NUMBER,
      hash: expect.stringMatching(/^[0-9a-f]{64}$/) as unknown,
      record: {
        identifier: IDENTIFIER,
        owner: wallet.publicKey(),
        attester: TELEGRAM,
        mark: 77,
      },
    });
    expect(story.slice(0, 3).sort()).toEqual(["config", "getLatestLedger", "pepper"]);
    expect(story.slice(3)).toEqual([
      "resolve",
      NUMBER,
      "makeProof",
      "getLatestLedger",
      "link",
      "sendTransaction",
      "resolve",
    ]);
    // The number service has no part in it.
    expect(asked.filter(({ to }) => to.includes("numbers.example"))).toEqual([]);
  });

  it("gives the prover what the circuit needs, and the contract what it looks at", async () => {
    const owner = "GAHB4NJZPQZ4N74SNJHGTJPOD7LAHBGTEWYDVQEHTTNDB6NFYXJHKPZB";
    const { salt, idToken } = await link({
      // Only the address matters up to the signature, which this wallet does not give.
      owner: { address: owner, signTransaction: () => Promise.reject(new Error("no")) },
    });
    const request = makeProof.mock.lastCall![0];
    const signed = idToken.slice(0, idToken.lastIndexOf("."));
    expect(request).toMatchObject({ signed, keyVersion: 1, salt });
    expect(bytesToHex(request.tie)).toBe(TIES[owner]);
    const text = concatBytes(utf8ToBytes("mergen/v2/id"), Uint8Array.of(0, 0, 0, 1));
    const digits = hexToBytes(BigInt(DIGITS).toString(16).padStart(14, "0"));
    expect(bytesToHex(hash(concatBytes(text, request.pepper, digits)))).toBe(IDENTIFIER);
  });

  it("puts the evidence where a signature would be, in the shape that the contract reads", async () => {
    const { idToken } = await link();
    const { called, name, args, auth, approval } = sentLink();
    expect([called, name]).toEqual([PAY, "link"]);
    const [attestedBy, identifier, owner, muxed, discoverable, expiresAt, issuedAt] = args.map(
      (arg) => scValToNative(arg) as unknown,
    );
    expect(attestedBy).toBe(TELEGRAM);
    expect(bytesToHex(identifier as Uint8Array)).toBe(IDENTIFIER);
    expect(owner).toBe(wallet.publicKey());
    expect([muxed, discoverable]).toEqual([null, true]);
    // The end counts from Telegram's answer, and the beginning is the ledger's own time.
    expect(expiresAt).toBe(BigInt(NOW - 20 + 30 * DAY));
    expect(issuedAt).toBe(BigInt(NOW));

    expect(auth).toHaveLength(2);
    expect(inspectAuthEntry(approval)).toMatchObject({ address: TELEGRAM, signed: true });
    const { credentials } = approval;
    if (credentials.type !== "sorobanCredentialsAddress") throw new Error("another kind");
    expect(credentials.address.signatureExpirationLedger).toBe(stellar.sequence + 60);
    const evidence = credentials.address.signature;
    if (evidence.type !== "scvMap") throw new Error("not a struct");
    const fields = evidence.map!.map(({ key: field, val }) => [scValToNative(field), val.type]);
    expect(fields).toEqual([
      ["digest", "scvBytes"],
      ["made_at", "scvU64"],
      ["proof", "scvBytes"],
      ["signature", "scvBytes"],
    ]);
    // The same names as in the contract's source, which writes them in this order as well.
    const struct = /pub struct Evidence \{([^}]*)\}/.exec(contractSource)![1]!;
    const named = [...struct.matchAll(/pub (\w+): (\w+)/g)].map(([, field, type]) => [field, type]);
    expect(named).toEqual([
      ["digest", "BytesN"],
      ["made_at", "u64"],
      ["proof", "Bytes"],
      ["signature", "BytesN"],
    ]);

    const shown = scValToNative(evidence) as Record<string, unknown>;
    const [header, payload, signature] = idToken.split(".");
    expect(bytesToHex(shown.digest as Uint8Array)).toBe(
      bytesToHex(hash(utf8ToBytes(`${header}.${payload}`))),
    );
    expect(shown.made_at).toBe(BigInt(NOW - 20));
    expect(shown.proof).toEqual(PROOF);
    const inBase64 = signature!.replace(/-/g, "+").replace(/_/g, "/");
    expect(bytesToBase64(shown.signature as Uint8Array).replace(/=+$/, "")).toBe(inBase64);

    // What is approved is the directory's `register` with these arguments, and nothing else.
    const root = approval.rootInvocation;
    if (root.function.type !== "sorobanAuthorizedFunctionTypeContractFn") throw new Error("no");
    const { contractAddress, functionName, args: approved } = root.function.contractFn;
    expect(Address.fromScAddress(contractAddress).toString()).toBe(DIRECTORY);
    expect(functionName.toString()).toBe("register");
    expect(approved.map((arg) => arg.toXdr("base64"))).toEqual(
      args.slice(0, 7).map((arg) => arg.toXdr("base64")),
    );
    expect(root.subInvocations).toEqual([]);
  });

  it("lasts for as many days as asked for, and never for more than thirty", async () => {
    for (const [days, lasts] of [
      [undefined, 30],
      [1, 1],
      [7, 7],
      [365, 30],
    ] as const) {
      Object.assign(stellar, { record: null });
      asked = [];
      expect((await link({ days })).result).toMatchObject({ ok: true });
      expect(scValToNative(sentLink().args[5]!)).toBe(BigInt(NOW - 20 + lasts * DAY));
    }
  });

  it("tells nobody the number, the answer or the secrets", async () => {
    const { salt, idToken } = await link();
    const { pepper } = makeProof.mock.lastCall![0];
    const text = (value: Uint8Array) => String.fromCharCode(...value);
    const secrets = {
      "the number": DIGITS,
      "the number as bytes": text(hexToBytes(BigInt(DIGITS).toString(16).padStart(10, "0"))),
      "the answer": idToken.split(".")[1]!,
      "what the answer says": "phone_number",
      "the pepper": text(pepper),
      "the salt": text(salt),
    };
    const asBytes = (said: string, read: (said: string) => Uint8Array) => {
      try {
        return text(read(said));
      } catch {
        return ""; // it stands for no bytes in this form
      }
    };
    /** Every text in a request, as it is, and as the bytes it may stand for. */
    const readings = (value: unknown): string[] => {
      if (typeof value === "object" && value !== null)
        return Object.values(value).flatMap(readings);
      const said = String(value);
      return [said, asBytes(said, hexToBytes), asBytes(said, base64ToBytes)];
    };
    expect(asked.length).toBeGreaterThan(7);
    for (const { to, body } of asked) {
      for (const [name, secret] of Object.entries(secrets)) {
        const told = [to, ...readings(body)].some((reading) => reading.includes(secret));
        expect(told, `${name} in a request to ${to}`).toBe(false);
      }
    }
    // The search does find what is there.
    const evidence = asked.flatMap(({ body }) => readings(body));
    expect(evidence.some((reading) => reading.includes(text(PROOF)))).toBe(true);
  });

  it("goes by Stellar's clock, however wrong the one of this device is", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: (NOW - 3 * DAY) * 1000 });
    // The proof takes 40 seconds, and the ledgers go on.
    makeProof.mockImplementation(async () => {
      Object.assign(stellar, { now: NOW + 40, sequence: stellar.sequence + 8 });
      return PROOF;
    });
    expect((await link()).result).toMatchObject({ ok: true });
    const { args, approval } = sentLink();
    expect(args.slice(5, 7).map((arg) => scValToNative(arg) as unknown)).toEqual([
      BigInt(NOW - 20 + 30 * DAY),
      BigInt(NOW + 40),
    ]);
    const { credentials } = approval;
    if (credentials.type !== "sorobanCredentialsAddress") throw new Error("another kind");
    expect(credentials.address.signatureExpirationLedger).toBe(stellar.sequence + 60);
  });

  it("links a contract account, which approves beside the contract that vouches", async () => {
    const feePayer = Keypair.random();
    const smart: ContractOwner = {
      address: "CCCYDQJAD2ASYR5LDYQJWHFNWIIWAMBNXJCMNBUYUJCTKA2Q73D76ZSX",
      feePayer,
      signAuthEntry: async (entryXdr) => {
        const entry = xdr.SorobanAuthorizationEntry.fromXDR(entryXdr, "base64");
        if (entry.credentials.type !== "sorobanCredentialsAddressV2") throw new Error("no");
        const { address: who, nonce, signatureExpirationLedger } = entry.credentials.addressV2;
        return new xdr.SorobanAuthorizationEntry({
          credentials: xdr.SorobanCredentials.sorobanCredentialsAddressV2(
            new xdr.SorobanAddressCredentials({
              address: who,
              nonce,
              signatureExpirationLedger,
              signature: map({ signed_by: xdr.ScVal.scvSymbol("passkey") }),
            }),
          ),
          rootInvocation: entry.rootInvocation,
        }).toXdr("base64");
      },
    };
    const { result } = await link({ owner: smart });
    expect(result).toMatchObject({ ok: true, record: { owner: smart.address } });
    expect(bytesToHex(makeProof.mock.lastCall![0].tie)).toBe(
      TIES.CCCYDQJAD2ASYR5LDYQJWHFNWIIWAMBNXJCMNBUYUJCTKA2Q73D76ZSX,
    );
    // It needs no line for dollars, so this is the directory's own `register`.
    const { called, name, auth } = sentLink();
    expect([called, name]).toEqual([DIRECTORY, "register"]);
    expect(auth.map((entry) => inspectAuthEntry(entry).address)).toEqual([smart.address, TELEGRAM]);
  });
});

describe("linking the number of one's own again", () => {
  it("takes the new record, and not the old one of a reader that is behind", async () => {
    stellar.record = { owner: wallet.publicKey(), expiresAt: NOW + 2 * DAY };
    network.mockClear();
    makeProof.mockImplementation(async () => {
      stellar.behind = 2; // the first two readings after the link
      return PROOF;
    });
    const { result } = await link();
    expect(result).toMatchObject({ ok: true });
    const end = result.ok ? Date.parse(result.record.expiresAt) / 1000 : 0;
    expect(end).toBe(NOW - 20 + 30 * DAY);
    expect(story.filter((what) => what === "resolve")).toHaveLength(4);
  });
});

describe("a link that cannot be", () => {
  it("ends before anybody is asked when the answer is not for this", async () => {
    const claims = (over: object) =>
      pretendToken(
        JSON.stringify({
          ...(JSON.parse(pretendClaims({ number: NUMBER, nonce })) as object),
          ...over,
        }),
      );
    const { nonce, salt } = startNumberProof({ ...places, owner: wallet.publicKey() })!;
    const others = startNumberProof({ ...places, owner: Keypair.random().publicKey() })!;
    for (const [why, idToken] of [
      ["another wallet's answer", await pretendLogin({ number: NUMBER, nonce: others.nonce })],
      ["another app's answer", await pretendLogin({ number: NUMBER, nonce, app: "9999999999" })],
      ["a made-up demo number", await pretendLogin({ number: "+447700900214", nonce })],
      ["no number", await claims({ phone_number: undefined })],
      ["a number that is not checked", await claims({ phone_number_verified: false })],
      ["no time", await claims({ iat: undefined })],
      ["half a second", await claims({ iat: NOW + 0.5 })],
      ["not an answer", "x.y.z"],
      ["nothing", ""],
    ] as const) {
      const { result } = await link({ salt, idToken });
      expect(result, why).toEqual({ ok: false, error: "not_proven" });
    }
    // The right answer with the secret of another login.
    expect((await link({ salt: others.salt })).result).toMatchObject({ error: "not_proven" });
    expect(network).not.toHaveBeenCalled();
    expect(story).toEqual([]);
  });

  it("ends before anybody is asked for a number that works in Telegram only", async () => {
    // Telegram sells these. No look-up takes one, so a payment could never find it.
    for (const number of ["+88801234567", "+8888888"]) {
      const { result } = await link({ login: { number } });
      expect(result, number).toEqual({ ok: false, error: "not_a_phone" });
    }
    expect(network).not.toHaveBeenCalled();
    expect(makeProof).not.toHaveBeenCalled();
  });

  it("ends before a proof is made when Telegram did not sign it, or too long ago", async () => {
    const begun = startNumberProof({ ...places, owner: wallet.publicKey() })!;
    const real = await pretendLogin({ number: NUMBER, nonce: begun.nonce, madeAt: NOW });
    const [header, payload, signature] = real.split(".");
    const forged = `${header}.${payload}.${signature!.slice(0, -8)}AAAAAAAA`;
    expect((await link({ salt: begun.salt, idToken: forged })).result).toMatchObject({
      error: "not_proven",
    });
    for (const [madeAt, fine] of [
      [NOW - 15 * 60, true],
      [NOW - 15 * 60 - 1, false],
      [NOW + 60, true],
      [NOW + 61, false],
    ] as const) {
      stellar.record = null;
      makeProof.mockClear();
      const { result } = await link({ login: { madeAt } });
      expect(result).toMatchObject(fine ? { ok: true } : { ok: false, error: "not_proven" });
      expect(makeProof).toHaveBeenCalledTimes(fine ? 1 : 0);
    }
  });

  it("leaves the signature to the contract on a page that cannot check one", async () => {
    const subtle = vi.spyOn(crypto, "subtle", "get");
    makeProof.mockImplementation(async () => {
      subtle.mockRestore();
      return PROOF;
    });
    const begun = startNumberProof({ ...places, owner: wallet.publicKey() })!;
    const idToken = await pretendLogin({ number: NUMBER, nonce: begun.nonce, madeAt: NOW });
    subtle.mockReturnValue(undefined as unknown as SubtleCrypto);
    expect((await link({ salt: begun.salt, idToken })).result).toMatchObject({ ok: true });
  });

  it("is taken when the number leads to another wallet, before the person waits for a proof", async () => {
    stellar.record = { owner: Keypair.random().publicKey(), expiresAt: NOW + DAY };
    expect((await link()).result).toEqual({ ok: false, error: "taken" });
    expect(story).not.toContain(NUMBER);
    expect(makeProof).not.toHaveBeenCalled();
  });

  it("does not believe a server that names another attester for the record", async () => {
    // A record that somebody else vouches for says nothing about this number: it is neither
    // taken nor the person's own. So the server's answer is no answer.
    for (const owner of [Keypair.random().publicKey(), wallet.publicKey()]) {
      stellar.record = { owner, expiresAt: NOW + DAY };
      stellar.vouchedBy = attester;
      expect((await link()).result).toEqual({ ok: false, error: "unavailable" });
    }
    expect(makeProof).not.toHaveBeenCalled();
    expect(story).not.toContain("link");
  });

  it("is unavailable, and asks nobody, when the places name no lookup key", async () => {
    // The number's identifier would be made with the published test key, and written down.
    expect((await link({ lookupKey: undefined })).result).toEqual({
      ok: false,
      error: "unavailable",
    });
    expect(network).not.toHaveBeenCalled();
    expect(makeProof).not.toHaveBeenCalled();
    // The same places with the key that they mean, also when it is the published one.
    const published = await link({
      lookupKey: TEST_LOOKUP_KEY,
      fetch: (input, init) =>
        String(input).startsWith(PEPPER_URL)
          ? Promise.reject(new Error("no"))
          : network(input, init),
    });
    expect(published.result).toMatchObject({ ok: true, number: NUMBER });
  });

  it("says that this device could not make the proof, and sends nothing", async () => {
    for (const fails of [
      () => Promise.reject(new Error("out of memory")),
      async () => new Uint8Array(100),
      async () => undefined as unknown as Uint8Array,
    ]) {
      makeProof.mockImplementation(fails);
      expect((await link()).result).toEqual({ ok: false, error: "no_proof" });
    }
    expect(story).not.toContain("link");
  });

  it("is unavailable without the contract, the lookup service or the time", async () => {
    const without = { ...directory, telegram: null };
    const own = { ...directory, attester: Keypair.random().publicKey() };
    for (const place of [without, own]) {
      expect((await link({ directory: place })).result).toEqual({
        ok: false,
        error: "unavailable",
      });
    }
    expect(network).not.toHaveBeenCalled();

    // A contract for another bot, or for another directory, is not the one that was named.
    stellar.config = { app: "9999999999", directory: DIRECTORY };
    expect((await link()).result).toEqual({ ok: false, error: "unavailable" });
    stellar.config = { app: PRETEND_APP, directory: contract(8) };
    expect((await link()).result).toEqual({ ok: false, error: "unavailable" });
    stellar.config = { app: PRETEND_APP, directory: DIRECTORY };

    const failing = (part: string): typeof fetch => {
      return async (input, init) =>
        `${String(input)} ${String(init?.body)}`.includes(part)
          ? Response.json({ error: "down" }, { status: 503 })
          : network(input, init);
    };
    for (const part of [PEPPER_URL, "getLatestLedger", "simulateTransaction"]) {
      expect((await link({ fetch: failing(part) })).result).toMatchObject({ error: "unavailable" });
    }
    expect(makeProof).not.toHaveBeenCalled();
    const busy: typeof fetch = async (input, init) =>
      String(input).startsWith(PEPPER_URL)
        ? Response.json({ retryAfter: 9 }, { status: 429 })
        : network(input, init);
    expect((await link({ fetch: busy })).result).toEqual({
      ok: false,
      error: "rate_limited",
      retryAfter: 9,
    });
  });

  it("is declined when the wallet does not sign", async () => {
    const signTransaction = () => Promise.reject(new Error("the person said no"));
    const owner = { address: wallet.publicKey(), signTransaction };
    expect((await link({ owner })).result).toEqual({ ok: false, error: "declined" });
  });
});

describe("a practice login", () => {
  /** The numbers around the practice ones, worked out: they are not kept for fiction. */
  const BEFORE = `+${Number(PRACTICE_RANGE.first) - 1}`;
  const AFTER = `+${Number(PRACTICE_RANGE.last) + 1}`;
  const PRACTICE = contract(10);
  const owner = wallet.publicKey();
  const practice = { contractId: PRACTICE, app: PRETEND_APP, insteadOf: attester };
  /** As in the public demo: Telegram's contract is for another app, and the practice one is named. */
  const directoryHere = { ...directory, telegram: { ...telegram, app: "9999999999" }, practice };
  const here = { ...places, directory: directoryHere };
  const start = (login: { practice?: boolean }) => startNumberProof({ ...here, ...login, owner })!;

  /** Logs in at the pretend Telegram with this number, and links in the way that `over` says. */
  async function practise(number: string, over: Partial<Parameters<typeof link>[0]> = {}) {
    const { nonce, salt } = start({ practice: true });
    const idToken = await pretendLogin({ number, nonce, madeAt: NOW - 20 });
    const answer = { salt, idToken, directory: directoryHere, practice: true };
    return (await link({ ...answer, ...over })).result;
  }

  beforeEach(() => {
    stellar.vouchedBy = PRACTICE;
  });

  it("links a practice number by the practice contract, for a day", async () => {
    // Also for somebody who asks for more.
    expect(await practise(NUMBER, { days: 30 })).toMatchObject({
      ok: true,
      number: NUMBER,
      record: { identifier: IDENTIFIER, owner, attester: PRACTICE },
    });
    // The same proof, checks and link as for a real number, by the other contract.
    expect(makeProof).toHaveBeenCalledTimes(1);
    const { called, name, args, approval } = sentLink();
    expect([called, name]).toEqual([PAY, "link"]);
    expect(scValToNative(args[0]!)).toBe(PRACTICE);
    expect(scValToNative(args[5]!)).toBe(BigInt(NOW - 20 + DAY));
    expect(inspectAuthEntry(approval)).toMatchObject({ address: PRACTICE });
  });

  it("links no other number, although the contract would believe it", async () => {
    for (const number of [BEFORE, AFTER, "+447700900214"]) {
      expect(await practise(number), number).toEqual({ ok: false, error: "not_proven" });
    }
    expect(network).not.toHaveBeenCalled();
    expect(makeProof).not.toHaveBeenCalled();
  });

  it("has a word of its own, and is worth nothing where Telegram's login is asked for", async () => {
    expect(start({ practice: true }).clientId).toBe(PRETEND_APP);
    expect(start({}).clientId).toBe("9999999999");

    // What came out of the practice login, handed in as Telegram's.
    expect(await practise(NUMBER, { practice: false })).toMatchObject({ error: "not_proven" });
    expect(await practise(AFTER, { practice: undefined })).toMatchObject({
      error: "not_proven",
    });
    // And an answer for the other login's word, whoever signed it.
    const other = start({});
    const idToken = await pretendLogin({ number: NUMBER, nonce: other.nonce, app: "9999999999" });
    expect(await practise(NUMBER, { idToken, salt: other.salt })).toMatchObject({
      error: "not_proven",
    });
    expect(network).not.toHaveBeenCalled();
  });

  it("is the only way to a practice number: Telegram's contract does not link one here", async () => {
    // Nobody would find such a link, because the rule names the practice contract for it.
    const { nonce, salt } = start({});
    const idToken = await pretendLogin({ number: NUMBER, nonce, app: "9999999999" });
    const { result } = await link({ directory: directoryHere, salt, idToken });
    expect(result).toEqual({ ok: false, error: "not_proven" });
    expect(network).not.toHaveBeenCalled();
  });

  it("is taken when somebody else practises with the number", async () => {
    stellar.record = { owner: Keypair.random().publicKey(), expiresAt: NOW + 60 };
    expect(await practise(NUMBER)).toEqual({ ok: false, error: "taken" });
    expect(makeProof).not.toHaveBeenCalled();
  });

  it("is there only for an app that names the practice contract", async () => {
    const strict = { ...directoryHere, attester: TELEGRAM };
    const own = { ...directoryHere, attester: Keypair.random().publicKey() };
    for (const place of [directory, { ...directory, practice: null }, strict, own]) {
      const where = { ...places, directory: place, practice: true };
      expect(startNumberProof({ ...where, owner })).toBeNull();
      expect(await practise(NUMBER, { directory: place })).toEqual({
        ok: false,
        error: "unavailable",
      });
    }
    // The ready-made demo has none until it is put in.
    expect(startNumberProof({ owner, practice: true })).toBeNull();
    const deployment = { ...TESTNET_DEPLOYMENT, practice: TESTNET_PRACTICE };
    const begun = startNumberProof({ deployment, owner, practice: true });
    expect(begun).toMatchObject({ clientId: PRETEND_APP });
    expect(startNumberProof({ deployment, owner })).toMatchObject({
      clientId: TESTNET_DEPLOYMENT.telegram!.app,
    });
    expect(network).not.toHaveBeenCalled();
  });
});

/**
 * What the test network answered on 2026-12-23 when that contract refused a proof: the event
 * in which the network names the contract and its error number, 6 (BadProof).
 */
const REFUSED_BY_TELEGRAM =
  "AAAAAAAAAAAAAAABonyKmRWtsbZWkMFniTd+D0kJdnZEaD+1qoFGKYARrBgAAAACAAAAAAAAAAIAAAAPAAAABWVycm9yAAAA" +
  "AAAAAgAAAAkAAAAGAAAAEAAAAAEAAAADAAAADgAAAChmYWlsZWQgYWNjb3VudCBhdXRoZW50aWNhdGlvbiB3aXRoIGVycm9y" +
  "AAAAEgAAAAEdm2LSwIoVKiMSwYI1y+dYhzMe3hWaT1qLVu1flREyYQAAAAIAAAAAAAAABg==";

describe("a proof that the contract does not accept", () => {
  it("is not proven, and is not tried again", async () => {
    stellar.refusal = {
      error: "HostError: Error(Auth, InvalidAction)",
      events: [REFUSED_BY_TELEGRAM],
    };
    expect((await link()).result).toEqual({ ok: false, error: "not_proven" });
    expect(story.filter((what) => what === "link")).toHaveLength(1);
    expect(story).not.toContain("sendTransaction");
  });
});

describe("the number in an answer", () => {
  it("is read with or without a plus, and nothing else is", async () => {
    const told = (digits: unknown) => pretendToken(JSON.stringify({ phone_number: digits }));
    expect(numberInToken(await told(DIGITS))).toBe(NUMBER);
    expect(numberInToken(await told(NUMBER))).toBe(NUMBER);
    for (const bad of ["abc", 5, "0212", "", null]) {
      expect(numberInToken(await told(bad))).toBeNull();
    }
    for (const bad of ["x.y.z", "", "a.b", `${await told(DIGITS)}.more`]) {
      expect(numberInToken(bad)).toBeNull();
    }
  });
});
