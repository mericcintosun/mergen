import { PRACTICE_RANGE, bytesToHex, identifierForNumber } from "@mergenpay/core";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeRpcs, found, NOT_FOUND } from "../../attester/src/fake-rpc";
import { createGateway, type HostedVars } from "./gateway";
import { DEMO, DEMO_KEY, DEMO_LOOKUP_SECRET, deploymentFiles } from "./test-deployments";

// Whose word counts for a number on a host: its own key's for a made-up one, and for a real one
// that of the contract in the deployment's file. A practice number has a contract of its own. The
// number service's own tests have the rule in every detail. These have the host around it: where
// the contracts come from, and that a wallet which has never heard of Mergen gets the same answer
// as an app.
// +1 212 555 0100 to 0199 are the practice numbers, which are made up. The number just after them
// stands in for a real one. It is worked out here, because it is not kept for fiction.

const ORIGIN = "https://mergen.test";
const DOMAIN = "mergen.test";
const RPC_URL = "https://rpc.test";
const MADE_UP = "+447700900214";
const PRACTICE_NUMBER = PRACTICE_RANGE.last;
const REAL = `+${Number(PRACTICE_RANGE.last) + 1}`;
const TELEGRAM = DEMO.telegram.contractId;
const PRACTICE = DEMO.practice.contractId;
const signer = Keypair.random();
const OURS = signer.publicKey();
const owner = Keypair.random().publicKey();

const demo: HostedVars = {
  MERGEN_DEPLOYMENT: "demo",
  ATTESTER_SECRET: signer.secret(),
  LOOKUP_SECRET: DEMO_LOOKUP_SECRET,
  LOOKUP_KEY_VERSION: "1",
  RPC_URL,
};

/** A number's identifier: v1 for who vouches with a key, v2 for the contract. */
const identifierOf = (number: string, version: 1 | 2) =>
  identifierForNumber(number, DEMO_KEY.secretKey, 1, "bls", version);

/** A directory in which `by` vouches for `identifier`. Returns whom it was asked about. */
function directory(by: string, identifier: string) {
  const asked: Array<[contract: string, by: unknown, identifier: string]> = [];
  fakeRpcs({
    [RPC_URL]: {
      simulate: ({ contractId, args }) => {
        const [id, attesters] = args as [Uint8Array, string[]];
        asked.push([contractId, attesters.join(), bytesToHex(id)]);
        const hit = attesters.join() === by && bytesToHex(id) === identifier;
        return hit ? found(by, owner, { keyVersion: 1 }) : NOT_FOUND;
      },
    },
  });
  return asked;
}

function app(number: string, vars = demo, files = {}): Promise<Response> {
  const body = JSON.stringify({ number });
  const request = new Request(`${ORIGIN}/svc/attester/v1/lookup`, { method: "POST", body });
  return createGateway(vars, { ...deploymentFiles, ...files })(request);
}
function wallet(number: string, vars = demo): Promise<Response> {
  const q = encodeURIComponent(`${number}*${DOMAIN}`);
  return createGateway(vars, deploymentFiles)(new Request(`${ORIGIN}/address?q=${q}&type=name`));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("on the public site", () => {
  it("a real number is found by the contract's word alone, in an app and in any wallet", async () => {
    const identifier = identifierOf(REAL, 2);
    const asked = directory(TELEGRAM, identifier);
    expect(await (await app(REAL)).json()).toMatchObject({
      status: "found",
      record: { owner, attester: TELEGRAM, identifier },
    });
    const res = await wallet(REAL);
    expect(res.status).toBe(200);
    // What a wallet is told has the fields of the standard and no others.
    expect(await res.json()).toEqual({
      stellar_address: `${REAL}*${DOMAIN}`,
      account_id: owner,
      memo_type: "text",
      memo: "TESTNET",
    });
    expect(asked).toEqual(Array(2).fill([DEMO.directory, TELEGRAM, identifier]));

    // The same number, vouched for with our key: nobody finds it.
    directory(OURS, identifierOf(REAL, 1));
    expect(await (await app(REAL)).json()).toEqual({ status: "none" });
    expect((await wallet(REAL)).status).toBe(404);
  });

  it("a practice number is found by the practice contract's word, and no other number is", async () => {
    const identifier = identifierOf(PRACTICE_NUMBER, 2);
    const asked = directory(PRACTICE, identifier);
    expect(await (await app(PRACTICE_NUMBER)).json()).toMatchObject({
      record: { owner, attester: PRACTICE, identifier },
    });
    expect(await (await wallet(PRACTICE_NUMBER)).json()).toMatchObject({ account_id: owner });
    expect(asked).toEqual(Array(2).fill([DEMO.directory, PRACTICE, identifier]));

    // Everybody can have that contract vouch for a real number as well. Nobody is told.
    const claimed = identifierOf(REAL, 2);
    const about = directory(PRACTICE, claimed);
    expect(await (await app(REAL)).json()).toEqual({ status: "none" });
    expect((await wallet(REAL)).status).toBe(404);
    const url = `${ORIGIN}/svc/attester/v1/records/${claimed}`;
    const byIdentifier = await createGateway(demo, deploymentFiles)(new Request(url));
    expect(await byIdentifier.json()).toEqual({ status: "none" });
    expect(about.map(([, by]) => by)).not.toContain(PRACTICE);
  });

  it("a made-up one is found by our own", async () => {
    const identifier = identifierOf(MADE_UP, 1);
    const asked = directory(OURS, identifier);
    expect(await (await app(MADE_UP)).json()).toMatchObject({
      record: { owner, attester: OURS, identifier },
    });
    expect(await (await wallet(MADE_UP)).json()).toMatchObject({ account_id: owner });
    expect(asked).toEqual(Array(2).fill([DEMO.directory, OURS, identifier]));
  });
});

describe("a host that is not like it", () => {
  const contract = (byte: number) => StrKey.encodeContract(new Uint8Array(32).fill(byte));

  it("goes by its own key for every number when its deployment has no such contract", async () => {
    const asked = directory(OURS, identifierOf(REAL, 1));
    for (const telegram of [undefined, null]) {
      const res = await app(REAL, demo, { demo: { ...DEMO, telegram } });
      expect(await res.json()).toMatchObject({ record: { attester: OURS } });
    }
    expect(asked).toHaveLength(2);
  });

  it("gets none of our contracts with a directory of its own, and may name one", async () => {
    const own = { ...demo, DIRECTORY_CONTRACT_ID: contract(50) };
    const asked = directory(OURS, identifierOf(REAL, 1));
    expect(await (await app(REAL, own)).json()).toMatchObject({ record: { attester: OURS } });
    const named = { ...own, TELEGRAM_ATTESTER: contract(51), PRACTICE_ATTESTER: contract(52) };
    for (const number of [REAL, PRACTICE_NUMBER]) {
      expect(await (await app(number, named)).json()).toEqual({ status: "none" });
    }
    // Without a practice contract those are numbers like any other.
    expect(await (await app(PRACTICE_NUMBER, own)).json()).toEqual({ status: "none" });
    expect(asked).toEqual([
      [contract(50), OURS, identifierOf(REAL, 1)],
      [contract(50), contract(51), identifierOf(REAL, 2)],
      [contract(50), contract(52), identifierOf(PRACTICE_NUMBER, 2)],
      [contract(50), OURS, identifierOf(PRACTICE_NUMBER, 1)],
    ]);
  });

  it("answers 503 when the contract that it names is none", async () => {
    const asked = directory(OURS, identifierOf(MADE_UP, 1));
    for (const wrong of [
      { ...demo, TELEGRAM_ATTESTER: OURS },
      { ...demo, PRACTICE_ATTESTER: OURS },
      { ...demo, TELEGRAM_ATTESTER: PRACTICE },
    ]) {
      expect((await app(MADE_UP, wrong)).status).toBe(503);
      expect((await wallet(MADE_UP, wrong)).status).toBe(503);
    }
    expect(asked).toHaveLength(0);
  });
});
