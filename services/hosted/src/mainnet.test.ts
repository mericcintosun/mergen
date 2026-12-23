import { Address, Keypair, Networks, StrKey, xdr } from "@stellar/stellar-sdk";
import {
  identifierForNumber,
  lookupKeyFromHex,
  newLookupSecret,
  publicKeyHex,
} from "@mergenpay/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createGateway, type HostedVars } from "./gateway";
import { deploymentFiles, SANDBOX } from "./test-deployments";

// The host on the main network. It only answers lookups. The network is faked here: a request
// to any server that a test did not name fails. Fictional numbers only (+44 7700 900 xxx).

const ORIGIN = "https://pay.example";
const DOMAIN = "pay.example";
const NUMBER = "+447700900900";
const CONTRACT = StrKey.encodeContract(new Uint8Array(32).fill(9));
const attester = Keypair.random().publicKey();
const owner = Keypair.random().publicKey();
const secret = newLookupSecret();
const key = lookupKeyFromHex(secret, 1);
const FIRST = "https://one.test";
const SECOND = "https://two.test";

const vars: HostedVars = {
  MERGEN_NETWORK: "mainnet",
  DIRECTORY_CONTRACT_ID: CONTRACT,
  ATTESTER_ADDRESS: attester,
  LOOKUP_SECRET: secret,
  LOOKUP_KEY_VERSION: "1",
  RPC_URL: FIRST,
  RPC_URL_FALLBACK: SECOND,
};

const entry = (name: string, val: xdr.ScVal) =>
  new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(name), val });
const u64 = (n: number) => xdr.ScVal.scvU64(BigInt(n));

/** A live record for `owner`, as the directory contract's `resolve` returns it. */
const RECORD = {
  results: [
    {
      xdr: xdr.ScVal.scvMap([
        entry("attester", new Address(attester).toScVal()),
        entry(
          "record",
          xdr.ScVal.scvMap([
            entry("discoverable", xdr.ScVal.scvBool(true)),
            entry("expires_at", u64(1_800_000_000)),
            entry("key_version", xdr.ScVal.scvU32(1)),
            entry("mark", xdr.ScVal.scvU32(2_864_434_397)),
            entry("mark_since", u64(1_798_000_000)),
            entry("muxed_id", xdr.ScVal.scvVoid()),
            entry("owner", new Address(owner).toScVal()),
            entry("owner_since", u64(1_799_000_000)),
            entry("verified_at", u64(1_799_500_000)),
          ]),
        ),
      ]).toXdr("base64"),
    },
  ],
};

/** What each Stellar server answers: a simulated result, or "down". Returns who was asked. */
function servers(answers: Record<string, unknown>) {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = String(input);
    asked.push(url);
    expect(answers, `a request to ${url}`).toHaveProperty([url]);
    if (answers[url] === "down") return new Response("down", { status: 502 });
    return Response.json({ jsonrpc: "2.0", id: 1, result: answers[url] });
  });
  return asked;
}

function ask(path: string, body?: unknown, settings = vars): Promise<Response> {
  const init = body === undefined ? undefined : { method: "POST", body: JSON.stringify(body) };
  return createGateway(settings, deploymentFiles)(new Request(`${ORIGIN}${path}`, init));
}

const question = `/address?q=${encodeURIComponent(`${NUMBER}*${DOMAIN}`)}&type=name`;
/** Every path a service answers on, with a body for the ones that take one. */
const SERVICE_PATHS: Array<[string, unknown?]> = [
  ["/svc/attester/health"],
  ["/svc/attester/v1/lookup", { number: NUMBER }],
  [`/svc/attester/v1/records/${"ab".repeat(32)}`],
  ["/svc/attester/v1/demo/voucher", { owner }],
  ["/svc/pepper/health"],
  ["/svc/pepper/v1/key"],
  ["/svc/pepper/v1/evaluate", { keyVersion: 0, blinded: "" }],
  ["/svc/wallets/health"],
  ["/address", { q: `${NUMBER}*${DOMAIN}`, type: "name" }],
  [question],
  ["/.well-known/stellar.toml"],
];

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the main network's host", () => {
  it("answers a wallet with the address and no memo", async () => {
    const asked = servers({ [FIRST]: RECORD });
    const res = await ask(question);
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({
      stellar_address: `${NUMBER}*${DOMAIN}`,
      account_id: owner,
    });
    expect(asked).toEqual([FIRST]);

    const toml = await (await ask("/.well-known/stellar.toml")).text();
    expect(toml).toContain(`FEDERATION_SERVER="${ORIGIN}/address"`);
    expect(toml).toContain(`NETWORK_PASSPHRASE="${Networks.PUBLIC}"`);
  });

  it("makes identifiers with its own key, and publishes the public half of it", async () => {
    servers({ [FIRST]: RECORD });
    const found = await ask("/svc/attester/v1/lookup", { number: NUMBER });
    const identifier = identifierForNumber(NUMBER, key.secretKey, 1, "bls");
    expect(await found.json()).toMatchObject({
      status: "found",
      record: { identifier, owner, identifierMode: "bls" },
    });
    const published = { keyVersion: 1, publicKey: publicKeyHex(key), testKey: false };
    expect(await (await ask("/svc/pepper/v1/key")).json()).toEqual(published);
    expect(await (await ask("/svc/attester/health")).json()).toEqual({
      ok: true,
      service: "attester",
      network: "mainnet",
      keyVersion: 1,
      store: "stellar",
      contractId: CONTRACT,
      attester,
    });
  });

  it("asks the second server when the first one cannot answer", async () => {
    const asked = servers({ [FIRST]: "down", [SECOND]: RECORD });
    expect((await ask(question)).status).toBe(200);
    expect(asked).toEqual([FIRST, SECOND]);
  });

  it("knows two servers of the main network when the settings name none", async () => {
    const unnamed = { ...vars, RPC_URL: undefined, RPC_URL_FALLBACK: undefined };
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      asked.push(String(input));
      return new Response("down", { status: 502 });
    });
    expect((await ask(question, undefined, unnamed)).status).toBe(503);
    expect(asked).toHaveLength(2);
    expect(new Set(asked).size).toBe(2);
    for (const url of asked) {
      expect(url).toMatch(/^https:\/\//);
      expect(url).not.toContain("testnet");
    }
  });

  it("hands out no vouchers and no money", async () => {
    const asked = servers({});
    for (const [path, body] of [
      ["/svc/attester/v1/demo/voucher", { owner }],
      ["/svc/attester/v1/demo/claim", { owner, ts: 1, sig: "x" }],
      ["/svc/attester/v1/demo/revoke", { identifier: "ab".repeat(32), owner, ts: 1, sig: "x" }],
      ["/svc/attester/v1/dev/fund", { address: owner }],
    ] as const) {
      const res = await ask(path, body);
      expect(res.status, path).toBe(404);
      expect(await res.json()).toEqual({ error: "not_found" });
    }
    expect(asked).toEqual([]);
  });

  it("never reads a signing key, and shows no secret in any answer", async () => {
    servers({ [FIRST]: RECORD });
    const read = vi.fn(() => Keypair.random().secret());
    const settings = Object.defineProperty({ ...vars }, "ATTESTER_SECRET", {
      get: read,
      enumerable: true,
    });
    for (const [path, body] of SERVICE_PATHS) {
      const text = await (await ask(path, body, settings)).text();
      expect(text, path).not.toContain(secret);
    }
    expect(read).not.toHaveBeenCalled();
  });

  it("goes by its attester for every number: Telegram's contract is not for this network", async () => {
    servers({ [FIRST]: RECORD });
    const settings = { ...vars, TELEGRAM_ATTESTER: SANDBOX.telegram.contractId };
    const real = "+12125550123"; // made up, like every number here
    const found = await ask("/svc/attester/v1/lookup", { number: real }, settings);
    expect(await found.json()).toMatchObject({
      record: { attester, identifier: identifierForNumber(real, key.secretKey, 1, "bls") },
    });
    const health = async (with_: HostedVars) =>
      (await ask("/svc/attester/health", undefined, with_)).json();
    expect(await health(settings)).toEqual(await health(vars));
  });

  it("answers 503 on every service path until it is fully set up", async () => {
    const asked = servers({});
    const broken: Array<[string, string | undefined]> = [
      ["DIRECTORY_CONTRACT_ID", undefined],
      ["DIRECTORY_CONTRACT_ID", "C123"],
      ["ATTESTER_ADDRESS", undefined],
      ["ATTESTER_ADDRESS", CONTRACT],
      ["LOOKUP_SECRET", undefined],
      ["LOOKUP_SECRET", secret.slice(1)],
      ["LOOKUP_KEY_VERSION", undefined],
      ["LOOKUP_KEY_VERSION", "0"],
      // Neither network's name: a mistake must not turn into the test network.
      ["MERGEN_NETWORK", "Mainnet"],
      ["MERGEN_NETWORK", "public"],
    ];
    for (const [name, value] of broken) {
      for (const [path, body] of SERVICE_PATHS) {
        const res = await ask(path, body, { ...vars, [name]: value });
        expect(res.status, `${name}=${value} ${path}`).toBe(503);
        expect(res.headers.get("cache-control")).toBe("no-store");
        expect(await res.text()).toContain("unavailable");
      }
      const other = await ask("/svc/nope/health", undefined, { ...vars, [name]: value });
      expect(other.status).toBe(404);
    }
    expect(asked).toEqual([]);
  });

  it("takes settings that arrive with spaces or a line end around them", async () => {
    servers({ [FIRST]: RECORD });
    const padded = Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, ` ${v}\n`]));
    expect((await ask(question, undefined, padded)).status).toBe(200);
  });
});

describe("the test network's host", () => {
  it("is what a host is when nothing else is said, with the contract of the repository", async () => {
    const signer = Keypair.random();
    for (const network of [undefined, "", "testnet"]) {
      const settings = { MERGEN_NETWORK: network, ATTESTER_SECRET: signer.secret() };
      const health = await ask("/svc/attester/health", undefined, settings);
      expect(await health.json()).toMatchObject({
        network: "testnet",
        keyVersion: 0,
        contractId: SANDBOX.directory,
        attester: signer.publicKey(),
      });
      const toml = await ask("/.well-known/stellar.toml", undefined, settings);
      expect(await toml.text()).toContain(Networks.TESTNET);
      const published = await ask("/svc/pepper/v1/key", undefined, settings);
      expect(await published.json()).toMatchObject({ testKey: true });
    }
  });

  it("can work with a directory and a lookup key of its own, in every service", async () => {
    const settings = {
      DIRECTORY_CONTRACT_ID: CONTRACT,
      ATTESTER_ADDRESS: attester,
      RPC_URL: FIRST,
      LOOKUP_SECRET: secret,
      LOOKUP_KEY_VERSION: "1",
    };
    servers({ [FIRST]: RECORD });
    const lookup = await ask("/svc/attester/v1/lookup", { number: NUMBER }, settings);
    expect(await lookup.json()).toMatchObject({
      record: { identifier: identifierForNumber(NUMBER, key.secretKey, 1, "bls") },
    });
    const published = await ask("/svc/pepper/v1/key", undefined, settings);
    expect(await published.json()).toMatchObject({ publicKey: publicKeyHex(key) });
    // It is still the test network: its answers carry the warning.
    expect(await (await ask(question, undefined, settings)).json()).toMatchObject({
      memo: "TESTNET",
    });
  });
});
