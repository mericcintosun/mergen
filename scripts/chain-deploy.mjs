#!/usr/bin/env node
// Puts the Mergen directory on Stellar TESTNET and points the local services and the web
// app at it. Testnet only: the network is fixed below and cannot be changed by a flag.
//
// What it does:
// 1. Builds the two contracts (contracts/directory, contracts/pay).
// 2. Makes a throwaway deployer key and, unless services/attester/.dev.vars already has
//    one, an attester key. Friendbot funds both with test money.
// 3. Deploys the directory (no admin, so its code can never be replaced) and the pay
//    contract that reads it and moves XLM and USDC.
// 4. Registers the sample payee (the sample demo number) in the directory, the same way
//    the app registers a number: the attester signs a voucher, the owner sends the call.
// 5. Writes the public addresses to contracts/testnet.json, and the local settings to
//    services/attester/.dev.vars and apps/web/.env.local (both ignored by git).
//
// Keys: the deployer key and the sample payee's key are dropped when the script ends. The
// attester key is written to services/attester/.dev.vars and nowhere else. No key is
// printed. The Stellar CLI gets a temporary settings folder, so your own CLI settings and
// identities are not read or changed.
//
// Run: node scripts/chain-deploy.mjs      (then restart `pnpm dev`)
// Needs: the `stellar` CLI, Rust with the wasm32v1-none target, and `pnpm install` done.

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  EXPLORER,
  RPC_URL,
  USDC,
  fund as friendbot,
  readVar,
  registerSample,
  writeVars,
} from "./lib/settings.mjs";

const PASSPHRASE = "Test SDF Network ; September 2015";

const root = fileURLToPath(new URL("..", import.meta.url));
const at = (...parts) => join(root, ...parts);
const WASM = {
  directory: at("contracts/target/wasm32v1-none/release/mergen_directory.wasm"),
  pay: at("contracts/target/wasm32v1-none/release/mergen_pay.wasm"),
};

function fail(message) {
  console.error(`\nStopped: ${message}`);
  process.exit(1);
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: "utf8", cwd: root, ...options });
  if (result.error) fail(`could not run ${command}: ${result.error.message}`);
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || "").trim().split("\n").slice(-12).join("\n");
    fail(`${command} ${args[0] ?? ""} ${args[1] ?? ""} failed.\n${detail}`);
  }
  return result.stdout;
}

/**
 * Runs the Stellar CLI on testnet with a throwaway settings folder and one signing key.
 * `command` is the subcommand words; `rest` is everything after the network flags.
 */
function stellar(configDir, secret, command, rest) {
  return run(
    "stellar",
    [
      ...command,
      "--rpc-url",
      RPC_URL,
      "--network-passphrase",
      PASSPHRASE,
      "--config-dir",
      configDir,
      ...rest,
    ],
    { env: { ...process.env, ...(secret ? { STELLAR_ACCOUNT: secret } : {}) } },
  );
}

function lastContractId(output) {
  const id = output
    .split("\n")
    .map((line) => line.trim())
    .reverse()
    .find((line) => /^C[A-Z2-7]{55}$/.test(line));
  if (!id) fail("the Stellar CLI did not print a contract address.");
  return id;
}

async function fund(address) {
  await friendbot(address).catch((err) => fail(err.message));
}

console.log("Building the contracts and the SDK…");
run("stellar", ["contract", "build"], { cwd: at("contracts") });
run("pnpm", ["--filter", "@mergen/core", "--filter", "@mergen/sdk", "build"]);
for (const path of Object.values(WASM)) if (!existsSync(path)) fail(`missing ${path}`);

const { Keypair } = (await import("./lib/stellar.mjs")).stellar;
const core = await import(pathToFileURL(at("packages/core/dist/index.js")).href);
const sdk = await import(pathToFileURL(at("packages/sdk/dist/index.js")).href);
const { bls12_381 } = await import(
  pathToFileURL(
    createRequire(at("packages/core/package.json")).resolve("@noble/curves/bls12-381.js"),
  ).href
);

// The lookup service's public key, in the uncompressed form the contract stores.
const lookupKey = Buffer.from(
  bls12_381.G2.Point.fromBytes(core.TEST_KEY.publicKey).toBytes(false),
).toString("hex");

const attesterVars = at("services/attester/.dev.vars");
const existing = await readVar(attesterVars, "ATTESTER_SECRET");
const attester = existing ? Keypair.fromSecret(existing) : Keypair.random();
const deployer = Keypair.random();
const sampleOwner = Keypair.random();

const configDir = await mkdtemp(join(tmpdir(), "mergen-deploy-"));
try {
  console.log("Getting test money for the deployer, the attester and the sample payee…");
  await Promise.all([deployer, attester, sampleOwner].map((key) => fund(key.publicKey())));

  console.log("Deploying the directory…");
  const directory = lastContractId(
    stellar(
      configDir,
      deployer.secret(),
      ["contract", "deploy"],
      [
        "--wasm",
        WASM.directory,
        "--",
        "--lookup_key",
        lookupKey,
        "--key_version",
        String(core.TEST_KEY.keyVersion),
      ],
    ),
  );

  const assetContract = (asset) =>
    lastContractId(stellar(configDir, null, ["contract", "id", "asset"], ["--asset", asset]));
  const assets = [
    { code: "XLM", contractId: assetContract("native"), issuer: null },
    {
      code: USDC.code,
      contractId: assetContract(`${USDC.code}:${USDC.issuer}`),
      issuer: USDC.issuer,
    },
  ];

  console.log("Deploying the pay contract…");
  const pay = lastContractId(
    stellar(
      configDir,
      deployer.secret(),
      ["contract", "deploy"],
      [
        "--wasm",
        WASM.pay,
        "--",
        "--directory",
        directory,
        "--tokens",
        JSON.stringify(assets.map((asset) => asset.contractId)),
      ],
    ),
  );

  console.log("Registering the sample payee…");
  const registered = await registerSample({
    sdk,
    core,
    contractId: directory,
    pay: { payContractId: pay, assets },
    attester,
    owner: sampleOwner,
  }).catch((err) => fail(err.message));

  const deployedAt = new Date().toISOString();
  await writeFile(
    at("contracts/testnet.json"),
    JSON.stringify(
      {
        network: "testnet",
        rpcUrl: RPC_URL,
        directory,
        pay,
        assets,
        attester: attester.publicKey(),
        lookupKeyVersion: core.TEST_KEY.keyVersion,
        deployedAt,
        sample: { number: core.SAMPLE_NUMBER, owner: sampleOwner.publicKey(), tx: registered.hash },
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );
  await writeVars(attesterVars, {
    ATTESTER_SECRET: attester.secret(),
    DIRECTORY_CONTRACT_ID: directory,
    SEED_OWNER: sampleOwner.publicKey(),
    SEED_AT: deployedAt,
  });
  await writeVars(at("apps/web/.env.local"), {
    VITE_DIRECTORY_CONTRACT_ID: directory,
    VITE_DIRECTORY_ATTESTER: attester.publicKey(),
  });

  console.log(`
Done. On Stellar testnet:
  Directory     ${EXPLORER}/contract/${directory}
  Pay           ${EXPLORER}/contract/${pay}
  Attester      ${EXPLORER}/account/${attester.publicKey()}
  Sample payee  ${EXPLORER}/tx/${registered.hash}

Wrote contracts/testnet.json, services/attester/.dev.vars and apps/web/.env.local.
Restart \`pnpm dev\` to use them.`);
} finally {
  await rm(configDir, { recursive: true, force: true });
}
