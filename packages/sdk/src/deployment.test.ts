import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import {
  TESTNET_DEPLOYMENT,
  directoryOf,
  mandateOf,
  settlePlaces,
  telegramOf,
  vouchingFor,
} from "./deployment";

const contract = (byte: number) => StrKey.encodeContract(new Uint8Array(32).fill(byte));

describe("the public demo", () => {
  it("is described completely, on the test network", () => {
    const demo = TESTNET_DEPLOYMENT;
    expect(demo.network).toBe("testnet");
    expect(demo.networkPassphrase).toContain("Test SDF Network");
    for (const id of [demo.directory, demo.pay, ...demo.assets.map((a) => a.contractId)]) {
      expect(StrKey.isValidContract(id)).toBe(true);
    }
    expect(StrKey.isValidEd25519PublicKey(demo.attester)).toBe(true);
    expect(demo.assets.map((a) => a.code).sort()).toEqual(["USDC", "XLM"]);
    expect(demo.lookupKey.publicKey).toHaveLength(96);
    expect(demo.attesterUrl).toMatch(/^https:/);
    expect(StrKey.isValidContract(demo.telegram!.contractId)).toBe(true);
    expect(demo.telegram).toMatchObject({ app: expect.stringMatching(/^\d+$/) as unknown });
    expect(demo.telegram!.insteadOf).toBe(demo.attester);
  });
});

describe("whose word counts for a number", () => {
  const REAL = "+12125550123";
  const DEMO = "+447700900214";
  const { attester, telegram } = directoryOf(TESTNET_DEPLOYMENT);
  const byService = { attester, version: 1 };
  const byContract = { attester: telegram!.contractId, version: 2 };

  it("is the contract's for a real number and the number service's for a made-up one", () => {
    expect(vouchingFor(REAL, { attester, telegram })).toEqual(byContract);
    expect(vouchingFor(DEMO, { attester, telegram })).toEqual(byService);
    // The made-up ones are a thousand numbers and no more.
    for (const [number, vouching] of [
      ["+447700900000", byService],
      ["+447700900999", byService],
      ["+447700901000", byContract],
      ["+447700899999", byContract],
      ["+4477009000001", byContract],
    ] as const) {
      expect(vouchingFor(number, { attester, telegram }), number).toEqual(vouching);
    }
  });

  it("is an app's own for every number, when it names an attester of its own", () => {
    const own = Keypair.random().publicKey();
    for (const number of [REAL, DEMO]) {
      expect(vouchingFor(number, { attester: own, telegram })).toEqual({
        attester: own,
        version: 1,
      });
    }
    expect(telegramOf({ attester: own, telegram })).toBeNull();
    // The documented way to say so: the demo with another attester in it.
    const deployment = { ...TESTNET_DEPLOYMENT, attester: own };
    expect(vouchingFor(REAL, directoryOf(deployment))).toEqual({ attester: own, version: 1 });
  });

  it("is the attester's for every number, where there is no contract", () => {
    for (const none of [null, undefined]) {
      expect(vouchingFor(REAL, { attester, telegram: none })).toEqual(byService);
      expect(telegramOf({ attester, telegram: none })).toBeNull();
    }
  });

  it("is the contract's alone, when it is named as the attester", () => {
    const only = { attester: telegram!.contractId, telegram };
    expect(vouchingFor(REAL, only)).toEqual(byContract);
    expect(vouchingFor(DEMO, only)).toEqual(byContract);
  });
});

describe("where a call goes", () => {
  it("is the public demo when nothing is given", () => {
    const places = settlePlaces({});
    expect(places.attesterUrl).toBe(TESTNET_DEPLOYMENT.attesterUrl);
    expect(places.pepperUrl).toBe(TESTNET_DEPLOYMENT.pepperUrl);
    expect(places.directory).toEqual(directoryOf(TESTNET_DEPLOYMENT));
    expect(places.pay?.payContractId).toBe(TESTNET_DEPLOYMENT.pay);
  });

  it("never mixes a service of one's own with the demo's contracts", () => {
    expect(settlePlaces({ attesterUrl: "https://numbers.example" })).toEqual({
      attesterUrl: "https://numbers.example",
    });
    expect(() => settlePlaces({ pepperUrl: "https://blind.example" })).toThrow(
      /attesterUrl is missing/,
    );
  });

  it("can be another deployment as a whole, with single places changed", () => {
    const own = { ...TESTNET_DEPLOYMENT, attesterUrl: "https://a.example", pay: contract(5) };
    const places = settlePlaces({ deployment: own, pepperUrl: "https://b.example" });
    expect(places).toMatchObject({
      attesterUrl: "https://a.example",
      pepperUrl: "https://b.example",
      pay: { payContractId: contract(5) },
    });
  });

  it("wants the mandate contract named for a directory that is not the demo's", () => {
    const other = { ...directoryOf(TESTNET_DEPLOYMENT), contractId: contract(6) };
    expect(() => mandateOf({}, other)).toThrow(/mandateContractId is missing/);
    expect(mandateOf({ mandateContractId: contract(7) }, other)).toBe(contract(7));
  });
});
