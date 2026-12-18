import { newLookupSecret, publicKeyHex } from "@mergenpay/core";
import { Keypair } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { deploymentFrom } from "./deployments";
import { createGateway, type DeploymentFiles, type HostedVars } from "./gateway";
import { DEMO, DEMO_KEY, DEMO_LOOKUP_SECRET, deploymentFiles, SANDBOX } from "./test-deployments";

// Which contracts a host works with, and that its lookup key belongs to them.

const signer = Keypair.random();
const demo: HostedVars = {
  MERGEN_DEPLOYMENT: "demo",
  ATTESTER_SECRET: signer.secret(),
  LOOKUP_SECRET: DEMO_LOOKUP_SECRET,
  LOOKUP_KEY_VERSION: "1",
};
const PATHS = [
  "/svc/attester/health",
  "/svc/attester/v1/rates",
  "/svc/pepper/v1/key",
  "/svc/wallets/health",
  "/.well-known/stellar.toml",
];

function get(vars: HostedVars, path: string, files: DeploymentFiles = deploymentFiles) {
  return createGateway(vars, files)(new Request(`https://mergen.test${path}`));
}

async function expectClosed(vars: HostedVars, files?: DeploymentFiles) {
  for (const path of PATHS) {
    const res = await get(vars, path, files);
    expect(res.status, path).toBe(503);
    expect(await res.text()).not.toContain(DEMO_LOOKUP_SECRET);
  }
}

describe("the demo", () => {
  it("works with its own contracts and its own lookup key", async () => {
    const health = await (await get(demo, "/svc/attester/health")).json();
    expect(health).toMatchObject({ contractId: DEMO.directory, keyVersion: 1 });
    const key = await (await get(demo, "/svc/pepper/v1/key")).json();
    expect(key).toEqual({ keyVersion: 1, publicKey: publicKeyHex(DEMO_KEY), testKey: false });
  });

  it("answers 503 without that key, or with any other", async () => {
    await expectClosed({ ...demo, LOOKUP_SECRET: "" });
    await expectClosed({ ...demo, LOOKUP_SECRET: "not a secret" });
    await expectClosed({ ...demo, LOOKUP_SECRET: newLookupSecret() });
    await expectClosed({ ...demo, LOOKUP_KEY_VERSION: "2" });
    await expectClosed({ ...demo, LOOKUP_KEY_VERSION: undefined });
  });

  it("offers real numbers only with a bot, and the sandbox never does", async () => {
    const options = async (vars: HostedVars) =>
      (await get(vars, "/svc/attester/v1/options")).json();
    expect(await options(demo)).toEqual({ demo: true, telegram: false });
    const bot = { TELEGRAM_CLIENT_ID: "8123456789" };
    expect(await options({ ...demo, ...bot })).toEqual({ demo: true, telegram: true });
    const sandbox = { ATTESTER_SECRET: signer.secret(), ...bot };
    expect(await options(sandbox)).toEqual({ demo: true, telegram: false });
  });
});

describe("the sandbox", () => {
  const sandbox = { ATTESTER_SECRET: signer.secret() };

  it("is what a host gets when it names no deployment", async () => {
    for (const name of [undefined, "", "sandbox", " sandbox\n"]) {
      const res = await get({ ...sandbox, MERGEN_DEPLOYMENT: name }, "/svc/attester/health");
      expect(await res.json()).toMatchObject({ contractId: SANDBOX.directory, keyVersion: 0 });
    }
  });

  it("does not take a secret key: its directory belongs to the published one", async () => {
    await expectClosed({ ...demo, MERGEN_DEPLOYMENT: "sandbox" });
  });
});

describe("a deployment that is not there", () => {
  it("is a 503, never another deployment", async () => {
    for (const name of ["Demo", "production", "mainnet"]) {
      await expectClosed({ ...demo, MERGEN_DEPLOYMENT: name });
    }
    for (const missing of [undefined, null, "", [], { ...DEMO, directory: "" }]) {
      await expectClosed(demo, { ...deploymentFiles, demo: missing });
    }
    await expectClosed(demo, {});
  });

  it("is told from a whole one by every part that the services need", () => {
    expect(deploymentFrom(DEMO)).toEqual({
      rpcUrl: DEMO.rpcUrl,
      directory: DEMO.directory,
      mandate: DEMO.mandate,
      lookupKeyVersion: 1,
      lookupPublicKey: DEMO.lookupPublicKey,
    });
    for (const part of Object.keys(deploymentFrom(DEMO)!)) {
      expect(deploymentFrom({ ...DEMO, [part]: undefined }), part).toBeNull();
    }
    expect(deploymentFrom({ ...DEMO, network: "mainnet" })).toBeNull();
  });
});
