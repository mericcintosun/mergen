import { TEST_LOOKUP_KEY, bytesToHex, lookupPublicKeyFromHex } from "@mergenpay/core";
import { TESTNET_PRACTICE } from "@mergenpay/sdk";
import { PRETEND_APP } from "@mergenpay/telegram-proof/pretend";
import { describe, expect, it } from "vitest";
import demo from "../../../../contracts/deployments/demo.json";
import sandbox from "../../../../contracts/deployments/sandbox.json";
import { config } from "./config";

describe("the lookup key", () => {
  it("in both deployment files is a point on the curve, which the app does not check itself", () => {
    for (const { lookupPublicKey, lookupKeyVersion } of [demo, sandbox]) {
      const { keyVersion, publicKey } = lookupPublicKeyFromHex(lookupPublicKey, lookupKeyVersion);
      expect(keyVersion).toBe(lookupKeyVersion);
      expect(bytesToHex(publicKey)).toBe(lookupPublicKey);
    }
  });

  it("is the published test key in a build for the sandbox", () => {
    const { keyVersion, publicKey } = TEST_LOOKUP_KEY;
    expect(config.lookupKey).toEqual({ keyVersion, publicKey });
    expect(sandbox.lookupPublicKey).toBe(bytesToHex(publicKey));
    expect(demo.lookupPublicKey).not.toBe(sandbox.lookupPublicKey);
  });
});

describe("the contracts behind the two logins", () => {
  it("are two on the public site: one for Telegram, and one for the pretend login", () => {
    expect(demo.practice.contractId).not.toBe(demo.telegram.contractId);
    expect(demo.practice.app).toBe(PRETEND_APP);
    expect(demo.telegram.app).not.toBe(PRETEND_APP);
    // The one that the SDK calls the practice contract of the public demo.
    expect({ ...demo.practice, insteadOf: demo.attester }).toEqual(TESTNET_PRACTICE);
  });

  it("are one in the sandbox, whose Telegram is a pretend one already", () => {
    expect(sandbox.telegram.app).toBe(PRETEND_APP);
    expect(sandbox).not.toHaveProperty("practice");
    expect(config.directory.practice).toBeNull();
  });
});
