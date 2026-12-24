import { PRACTICE_RANGE } from "@mergenpay/core";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { PRETEND_APP } from "../../telegram-proof/src/pretend-telegram";
import {
  TESTNET_DEPLOYMENT,
  TESTNET_PRACTICE,
  directoryOf,
  mandateOf,
  practiceOf,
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

describe("the word of the practice contract", () => {
  // Everybody knows the key it goes by, so everybody can have it vouch for any number they like.
  // What keeps that harmless is the rule here, and nothing on Stellar.
  const { attester, telegram } = directoryOf(TESTNET_DEPLOYMENT);
  const practice = TESTNET_PRACTICE;
  const named = { attester, telegram, practice };
  const byPractice = { attester: practice.contractId, version: 2 };
  const first = Number(PRACTICE_RANGE.first);
  const numbers = Array.from({ length: PRACTICE_RANGE.size }, (_, n) => `+${first + n}`);
  const OTHERS = [
    // The number before the range and the one after it. For this package they are real numbers,
    // so they are worked out here and not written down.
    `+${first - 1}`,
    `+${first + PRACTICE_RANGE.size}`,
    // Made-up ones that our own service vouches for.
    "+447700900000",
    "+447700900214",
    "+447700900999",
    // Not phone numbers at all, however much they look like one of the hundred.
    "+1212555010",
    "+121255501000",
    "12125550100",
    "+1 212 555 0100",
    "+12125550100 ",
    "+12125550100\n",
    "+4412125550100",
    "",
  ];

  it("counts for the hundred practice numbers, where the contract is named", () => {
    expect(numbers.at(-1)).toBe(PRACTICE_RANGE.last);
    for (const number of numbers) expect(vouchingFor(number, named), number).toEqual(byPractice);
    // Telegram's contract does not count for them then, whatever record it has.
    expect(practiceOf(named)).toBe(practice);
    expect(vouchingFor(numbers[0]!, { ...named, telegram: null })).toEqual(byPractice);
  });

  it("counts for nothing else: every other number is as it was without the contract", () => {
    for (const other of OTHERS) {
      const vouching = vouchingFor(other, named);
      expect(vouching, JSON.stringify(other)).toEqual(vouchingFor(other, { attester, telegram }));
      expect(vouching.attester).not.toBe(practice.contractId);
      // Nor where our own service is all that there is.
      expect(vouchingFor(other, { ...named, telegram: null })).toEqual({ attester, version: 1 });
    }
  });

  it("counts for nobody who has not named it, and the ready-made demo does not", () => {
    expect(TESTNET_DEPLOYMENT.practice).toBeUndefined();
    expect(directoryOf(TESTNET_DEPLOYMENT).practice).toBeUndefined();
    for (const none of [null, undefined]) {
      expect(practiceOf({ attester, practice: none })).toBeNull();
      for (const number of numbers) {
        expect(vouchingFor(number, { attester, telegram, practice: none })).toEqual({
          attester: telegram!.contractId,
          version: 2,
        });
      }
    }
    // The documented way to switch it on.
    const deployment = { ...TESTNET_DEPLOYMENT, practice };
    expect(vouchingFor(numbers[7]!, directoryOf(deployment))).toEqual(byPractice);
  });

  it("counts for nobody who goes by an attester of their own", () => {
    const own = Keypair.random().publicKey();
    expect(practiceOf({ attester: own, practice })).toBeNull();
    for (const number of [...numbers, ...OTHERS]) {
      expect(vouchingFor(number, { ...named, attester: own })).toEqual({
        attester: own,
        version: 1,
      });
    }
  });

  it("counts for nobody who takes only what Telegram has signed", () => {
    const strict = { ...named, attester: telegram!.contractId };
    expect(practiceOf(strict)).toBeNull();
    for (const number of [...numbers, ...OTHERS]) {
      expect(vouchingFor(number, strict)).toEqual({ attester: telegram!.contractId, version: 2 });
    }
  });

  it("is worth nothing where somebody names the contract as the attester of all numbers", () => {
    // Its circuit makes identifiers of the second version only. So there is no record of its
    // under one of the first, and nobody is found.
    const all = { ...named, attester: practice.contractId };
    expect(practiceOf(all)).toBeNull();
    for (const number of [...numbers, ...OTHERS]) {
      expect(vouchingFor(number, all).version, JSON.stringify(number)).toBe(1);
    }
  });

  it("belongs to another contract than the one for real numbers", () => {
    expect(StrKey.isValidContract(practice.contractId)).toBe(true);
    expect(practice.contractId).not.toBe(telegram!.contractId);
    expect(practice.insteadOf).toBe(attester);
    // The pretend Telegram signs for this app, and the real one never does.
    expect(practice.app).toBe(PRETEND_APP);
    expect(telegram!.app).not.toBe(PRETEND_APP);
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
