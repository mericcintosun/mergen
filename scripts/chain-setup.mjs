#!/usr/bin/env node
// Prepares this machine to keep links on Stellar TESTNET, without deploying anything.
// `pnpm dev` runs it before the servers start; it does its work once and then only checks.
//
// The sandbox is a set of public contracts (contracts/deployments/sandbox.json). Records in its
// directory are stored per attester, and anyone may be an attester, so every copy of this
// repository gets its own:
//
// 1. Makes an attester key for this machine, unless services/attester/.dev.vars has one: a key
//    that is there is always kept. Friendbot gives it test money.
// 2. Links the sample number under that attester, unless it is linked.
// 3. Writes the settings to services/attester/.dev.vars and apps/web/.env.local (both ignored
//    by git). The attester key is in the first one and nowhere else; no key is printed.
//
// When Stellar testnet cannot be reached, the settings stay as they are and the app starts all
// the same. Testnet only: no flag changes the network.
//
// Run: pnpm chain:setup            (or just `pnpm dev`)
// To deploy contracts of your own instead: pnpm chain:deploy

import { chmod, stat } from "node:fs/promises";
import { at, builtPackage, linkNumber, readDeployment, readRecord } from "./lib/contracts.mjs";
import { ledgerOf } from "./lib/ledger.mjs";
import {
  EXPLORER,
  SAMPLE_DAYS,
  TESTNET,
  balanceOf,
  fund,
  readVar,
  writeVars,
} from "./lib/settings.mjs";
import { stellar } from "./lib/stellar.mjs";

const { Keypair, StrKey } = stellar;

const attesterVars = at("services/attester/.dev.vars");
const webVars = at("apps/web/.env.local");

/** Says what is missing, and lets `pnpm dev` carry on. */
function goOn(why) {
  console.log(
    `${why}\nThe app starts, but numbers cannot be linked until \`pnpm chain:setup\` works.`,
  );
  process.exit(0);
}

const deployment = await readDeployment("sandbox");
if (!deployment) goOn("contracts/deployments/sandbox.json is missing.");
const core = await builtPackage("core").catch((err) => goOn(err.message));

const saved = await readVar(attesterVars, "ATTESTER_SECRET");
if (saved && !StrKey.isValidEd25519SecretSeed(saved)) {
  goOn(
    "ATTESTER_SECRET in services/attester/.dev.vars is not a Stellar key. Correct it, or delete the line.",
  );
}
const attester = saved ? Keypair.fromSecret(saved) : Keypair.random();
if (!saved) {
  console.log("First run: preparing this machine to keep links on Stellar testnet…");
  await writeVars(attesterVars, { ATTESTER_SECRET: attester.secret() });
}
// A file with a key in it is nobody else's to read, on a shared computer either.
if (((await stat(attesterVars)).mode & 0o077) !== 0) await chmod(attesterVars, 0o600);

/**
 * Points the number service and the web app at the sandbox and at this machine's attester.
 * `sample`: the sample payee, when it has just been linked.
 */
async function writeSettings(sample = {}) {
  await writeVars(attesterVars, {
    DIRECTORY_CONTRACT_ID: deployment.directory,
    MANDATE_CONTRACT_ID: deployment.mandate,
    ...sample,
    // Whose word counts for real numbers, if the sandbox has such a contract. It comes last: a
    // file that is older than this setting gets it at its end, and the order has to be the same
    // everywhere (see services/attester/wrangler.jsonc).
    TELEGRAM_ATTESTER: deployment.telegram?.contractId ?? null,
  });
  await writeVars(webVars, {
    VITE_DIRECTORY_ATTESTER: attester.publicKey(),
    // An earlier version of this script named the contract here. Now the app reads the file.
    VITE_DIRECTORY_CONTRACT_ID: null,
  });
}

const ledger = ledgerOf(TESTNET);
const { keyVersion, secretKey } = core.TEST_LOOKUP_KEY;
const number = core.SAMPLE_NUMBER;
const identifier = core.identifierForNumber(number, secretKey, keyVersion, "bls-test-key");

try {
  const record = await readRecord(ledger, deployment, identifier, attester.publicKey());
  if (record && record.expiresAt > Date.now() / 1000) {
    await writeSettings();
    process.exit(0);
  }

  console.log("Linking the sample number on Stellar testnet…");
  const owner = Keypair.random();
  await Promise.all([
    (await balanceOf(attester.publicKey())) === null ? fund(attester.publicKey()) : null,
    fund(owner.publicKey()),
  ]);
  const days = SAMPLE_DAYS;
  const { hash } = await linkNumber(ledger, deployment, { attester, owner, identifier, days });

  await writeSettings({ SEED_OWNER: owner.publicKey(), SEED_AT: new Date().toISOString() });
  console.log(`Ready. This machine's records on Stellar testnet:
  Directory      ${EXPLORER}/contract/${deployment.directory}
  Attester       ${EXPLORER}/account/${attester.publicKey()}
  Sample number  ${EXPLORER}/tx/${hash}`);
} catch (err) {
  goOn(`Stellar testnet could not be used (${err?.message ?? "network error"}).`);
}
