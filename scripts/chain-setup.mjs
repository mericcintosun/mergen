#!/usr/bin/env node
// Prepares this machine to keep links on Stellar TESTNET, without deploying anything.
// `pnpm dev` runs it before the servers start; it does its work once and then only checks.
//
// The Mergen directory is one public contract (its address is in contracts/testnet.json).
// Records in it are stored per attester, and anyone may be an attester, so every copy of
// this repository gets its own:
//
// 1. Makes a throwaway attester key for this machine and a sample payee key. Friendbot
//    funds both with test money.
// 2. Registers the sample payee (the sample demo number) under the new attester.
// 3. Writes the settings to services/attester/.dev.vars and apps/web/.env.local (both
//    ignored by git). The attester key is written there and nowhere else; no key is printed.
//
// If Stellar testnet cannot be reached, nothing is written and the app runs with the local
// stand-in store instead. Testnet only: no flag changes the network.
//
// Run: pnpm chain:setup            (or just `pnpm dev`)
// To deploy contracts of your own instead: pnpm chain:deploy

import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  EXPLORER,
  RPC_URL,
  fund,
  readVar,
  registerSample,
  sampleIdentifier,
  writeVars,
} from "./lib/settings.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const at = (...parts) => join(root, ...parts);
const attesterVars = at("services/attester/.dev.vars");
const webVars = at("apps/web/.env.local");

/** Says why records stay local, and lets `pnpm dev` carry on. */
function standIn(reason) {
  console.log(`Links stay in the local stand-in store: ${reason}`);
  process.exit(0);
}

let deployment;
try {
  deployment = JSON.parse(await readFile(at("contracts/testnet.json"), "utf8"));
} catch {
  standIn("contracts/testnet.json is missing.");
}
if (!existsSync(at("packages/sdk/dist/index.js"))) {
  standIn("the SDK is not built yet (run `pnpm install` and `pnpm build`).");
}

const { Keypair, StrKey } = (await import("./lib/stellar.mjs")).stellar;
const core = await import(pathToFileURL(at("packages/core/dist/index.js")).href);
const sdk = await import(pathToFileURL(at("packages/sdk/dist/index.js")).href);

const contractId = deployment.directory;
const pay = { payContractId: deployment.pay, assets: deployment.assets };
const savedSecret = await readVar(attesterVars, "ATTESTER_SECRET");
const savedContract = await readVar(attesterVars, "DIRECTORY_CONTRACT_ID");
const ready =
  savedSecret && StrKey.isValidEd25519SecretSeed(savedSecret) && savedContract === contractId;
const attester = ready ? Keypair.fromSecret(savedSecret) : Keypair.random();
const target = { rpcUrl: RPC_URL, contractId, attester: attester.publicKey() };

try {
  if (ready) {
    // Already set up. The sample payee's record ends after 90 days, so check it is still there.
    const sample = await sdk.readDirectory(sampleIdentifier(core), target);
    if (sample.status === "unavailable") {
      console.log(
        "Stellar testnet did not answer. The app starts, but links and lookups answer " +
          '"unavailable" until it does.',
      );
    }
    if (sample.status === "found" || sample.status === "unavailable") {
      await writeVars(webVars, {
        VITE_DIRECTORY_CONTRACT_ID: contractId,
        VITE_DIRECTORY_ATTESTER: attester.publicKey(),
      });
      process.exit(0);
    }
    console.log("The sample payee's record has ended. Registering a new one on Stellar testnet…");
  } else {
    console.log("First run: preparing this machine to keep links on Stellar testnet…");
  }

  const sampleOwner = Keypair.random();
  await Promise.all([
    // An attester that is set up already has test money.
    ready ? null : fund(attester.publicKey()),
    fund(sampleOwner.publicKey()),
  ]);
  const owner = sampleOwner;
  const sample = await registerSample({ sdk, core, contractId, pay, attester, owner });

  await writeVars(attesterVars, {
    ATTESTER_SECRET: attester.secret(),
    DIRECTORY_CONTRACT_ID: contractId,
    SEED_OWNER: sampleOwner.publicKey(),
    SEED_AT: sample.at,
  });
  await writeVars(webVars, {
    VITE_DIRECTORY_CONTRACT_ID: contractId,
    VITE_DIRECTORY_ATTESTER: attester.publicKey(),
  });
  console.log(`Ready. This machine's records on Stellar testnet:
  Directory     ${EXPLORER}/contract/${contractId}
  Attester      ${EXPLORER}/account/${attester.publicKey()}
  Sample payee  ${EXPLORER}/tx/${sample.hash}`);
} catch (err) {
  if (ready) {
    // The settings on disk still work; only the sample payee could not be renewed.
    console.log(`Could not renew the sample payee (${err?.message ?? "network error"}).`);
    process.exit(0);
  }
  const why = `Stellar testnet could not be reached (${err?.message ?? "network error"}).`;
  if (savedSecret && savedContract) {
    // Settings for an earlier directory contract are still on disk, and the services read them.
    console.log(`${why}\nThis machine keeps the settings it had (directory ${savedContract}).`);
    process.exit(0);
  }
  standIn(why);
}
