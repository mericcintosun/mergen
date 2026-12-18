import { TEST_LOOKUP_KEY, bytesToHex, lookupPublicKeyFromHex } from "@mergenpay/core";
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
