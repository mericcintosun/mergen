import { StrKey } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { TESTNET_DEPLOYMENT, directoryOf, mandateOf, settlePlaces } from "./deployment";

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
