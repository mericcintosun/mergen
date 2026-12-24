#!/usr/bin/env node
// Puts the Mergen contracts on Stellar TESTNET. Testnet only: the network is fixed and cannot
// be changed by a flag (scripts/mainnet is the only code that works on the main network).
//
//   pnpm chain:deploy             the sandbox: for `pnpm dev`, CI and contributors
//   pnpm chain:deploy demo        what the public site uses (maintainers)
//   pnpm chain:deploy sandbox demo
//   pnpm chain:deploy sandbox --only mandate      one new contract next to those there are
//   pnpm chain:deploy demo --only telegram        the one that vouches for real numbers
//   pnpm chain:deploy demo --only practice        the one that vouches for practice numbers
//
// What it does:
// 1. Builds the contracts and puts their code on testnet, unless it is there already.
// 2. Creates a directory, a pay contract, a mandate contract, the contract that vouches for real
//    numbers and the example, with a throwaway key that is dropped when the script ends. The
//    demo gets the practice contract as well. None of them has an admin, so nobody can replace
//    their code afterwards.
// 3. Links the sample number in the new directory, the way the app links a number.
// 4. Writes the public addresses to contracts/deployments/<name>.json.
//
// With --only it replaces just the mandate contract, the example, the contract for real numbers
// or the one for practice numbers. A new directory or pay contract always means a whole new
// deployment. With another contract for real numbers, or for practice numbers, the links that
// the old one approved do not count any more.
//
// The two deployments differ in two things. One is the lookup key behind the identifiers. The
// sandbox uses the PUBLISHED TEST KEY, so anybody can run the whole system, and it hides
// nothing. The demo uses a secret of its own, made here on the first run and kept in
// services/hosted/.demo.vars (ignored by git). Without that file nobody can tell which record
// belongs to which number, and its links have to be made again. The other is Telegram: the demo
// takes the word of the real one, and the sandbox that of a pretend one, whose key is public
// (packages/telegram-proof/src/pretend-telegram.ts).
//
// The practice contract of the demo takes the word of that pretend one too, so everybody can
// have it vouch for any number. Its word counts for +1 212 555 0100 to 0199 only, because every
// reader keeps to that (`vouchingFor` in packages/sdk). The sandbox needs none: there the
// contract for real numbers believes the pretend Telegram already.
//
// The attester is the one in services/attester/.dev.vars. No key is ever printed.
//
// Needs: the `stellar` CLI, Rust with the wasm32v1-none target, and `pnpm install` done.
// Afterwards: `pnpm chain:setup` points this machine at the new sandbox (`pnpm dev` does it too).
// And `pnpm chain:keepalive`, because the network stores a new contract for seven days only.

import { chmod, stat } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import {
  CONTRACTS,
  assetsOn,
  at,
  buildContracts,
  builtCode,
  builtPackage,
  contractOf,
  directoryArgs,
  linkNumber,
  mandateArgs,
  onePerNumberArgs,
  payArgs,
  telegramArgs,
  readDeployment,
  readRecord,
  writeDeployment,
} from "./lib/contracts.mjs";
import { args, call, ledgerOf, sha256 } from "./lib/ledger.mjs";
import {
  EXPLORER,
  PRICES,
  RPC_URL,
  SAMPLE_DAYS,
  TELEGRAM,
  TESTNET,
  USDC,
  fund,
  readVar,
  writeVars,
} from "./lib/settings.mjs";
import { stellar } from "./lib/stellar.mjs";

const { Keypair } = stellar;

/** What the example gives to each number, and what it starts with, in stroops of XLM. */
const GIFT = 5n * 10_000_000n;
const GIFTS = 5_000n * 10_000_000n;
const ATTESTER_VARS = at("services/attester/.dev.vars");
const DEMO_VARS = at("services/hosted/.demo.vars");

function fail(message) {
  console.error(`\nStopped: ${message}`);
  process.exit(1);
}

const wanted = process.argv.slice(2);
const flag = wanted.indexOf("--only");
const only = flag < 0 ? null : (wanted.splice(flag, 2)[1] ?? "");
if (only !== null && !["mandate", "onePerNumber", "telegram", "practice"].includes(only)) {
  fail("--only takes mandate, onePerNumber, telegram or practice.");
}
if (wanted.length === 0) wanted.push("sandbox");
for (const name of wanted) {
  if (name !== "sandbox" && name !== "demo") fail(`there is no deployment called "${name}".`);
}
if (only === "practice" && wanted.includes("sandbox")) {
  fail(
    "the sandbox needs no practice contract: the one for real numbers believes the pretend Telegram there.",
  );
}

console.log("Building the contracts…");
const problem = buildContracts();
if (problem === "missing") fail("Rust and the Stellar CLI are needed to build the contracts.");
if (problem) fail(problem);

const core = await builtPackage("core").catch((err) => fail(err.message));
const ledger = ledgerOf(TESTNET);
await ledger.checkNetwork().catch((err) => fail(err.message));

/** The demo's own lookup key: the one in its file, or a new one that is written there. */
async function demoLookupKey() {
  const ignored = spawnSync("git", ["check-ignore", "-q", DEMO_VARS], { cwd: at(".") });
  if (ignored.status !== 0) fail("services/hosted/.demo.vars is not ignored by git.");
  const version = 1;
  const saved = await readVar(DEMO_VARS, "LOOKUP_SECRET");
  const secret = saved ?? core.newLookupSecret();
  if (!saved) {
    await writeVars(DEMO_VARS, { LOOKUP_SECRET: secret, LOOKUP_KEY_VERSION: String(version) });
    await chmod(DEMO_VARS, 0o600);
  }
  // What is on the disk is what counts: a key that was not kept is of no use.
  const kept = await readVar(DEMO_VARS, "LOOKUP_SECRET");
  const { mode } = await stat(DEMO_VARS);
  if (kept !== secret || (mode & 0o077) !== 0) fail("the demo's lookup key could not be kept.");
  return core.lookupKeyFromHex(secret, version);
}

const lookupKeys = {
  sandbox: () => core.TEST_LOOKUP_KEY,
  demo: demoLookupKey,
};

/** The key that vouches for made-up numbers: the one of this machine, or a new one. */
async function readAttester() {
  const saved = await readVar(ATTESTER_VARS, "ATTESTER_SECRET");
  const key = saved ? Keypair.fromSecret(saved) : Keypair.random();
  if (!saved) {
    await writeVars(ATTESTER_VARS, { ATTESTER_SECRET: key.secret() });
    await chmod(ATTESTER_VARS, 0o600);
  }
  return key;
}

// The mandate contract and the two that check a login have nothing to do with that key.
const attester = only === null || only === "onePerNumber" ? await readAttester() : null;
const deployer = Keypair.random();

console.log("Getting test money…");
await Promise.all([deployer, attester].filter(Boolean).map((key) => fund(key.publicKey()))).catch(
  (err) => fail(err.message),
);

const code = {};
for (const name of only ? [only] : Object.keys(CONTRACTS)) {
  const wasm = await builtCode(name);
  if (!wasm) fail(`the ${name} contract was not built.`);
  code[name] = sha256(wasm);
  if (await ledger.hasCode(code[name])) continue;
  console.log(`Uploading the code of ${name} (${wasm.length} bytes)…`);
  await ledger.upload(deployer, wasm, 200);
}

const assets = assetsOn(TESTNET.passphrase, USDC);
const xlm = assets[0].contractId;
const create = async (name, values) => (await ledger.create(deployer, code[name], values, 20)).id;

const createMandate = (directory) => create("mandate", mandateArgs({ directory, assets }));

/** The key that the real Telegram signs with, as it publishes it. */
async function telegramKey() {
  const res = await fetch(TELEGRAM.keysUrl, { signal: AbortSignal.timeout(15_000) });
  const { keys } = await res.json();
  const key = keys.find(({ kid }) => kid === TELEGRAM.keyId);
  const modulus = Buffer.from(key?.n ?? "", "base64url");
  if (key?.kty !== "RSA" || key.alg !== "RS256" || key.e !== "AQAB" || modulus.length !== 256) {
    throw new Error("Telegram's key is not the kind that the contract checks.");
  }
  return modulus;
}

/** A contract that believes the pretend Telegram, whose key everybody knows. */
async function createPretend(name, directory) {
  const { PRETEND_APP: app, PRETEND_KEY: key } =
    await import("../packages/telegram-proof/src/pretend-telegram.ts");
  return { contractId: await create(name, telegramArgs({ directory, app, key })), app };
}

/** The contract for real numbers: the real Telegram for the demo, a pretend one for the sandbox. */
async function createTelegram(name, directory) {
  if (name !== "demo") return createPretend("telegram", directory);
  const { app } = TELEGRAM;
  const values = telegramArgs({ directory, app, key: await telegramKey() });
  return { contractId: await create("telegram", values), app };
}

/** The example, with money for its first gifts. */
async function createOnePerNumber(name, directory) {
  const id = await create(
    "onePerNumber",
    onePerNumberArgs({ directory, attester: attester.publicKey(), token: xlm, amount: GIFT }),
  );
  const gifts = call(xlm, "transfer", [
    args.address(deployer.publicKey()),
    args.address(id),
    args.i128(name === "demo" ? GIFTS : GIFT * 100n),
  ]);
  await ledger.send(deployer, [gifts], 1);
  return id;
}

/** One new contract in a deployment that is there already. */
async function replace(name) {
  const deployment = await readDeployment(name);
  if (!deployment)
    fail(`contracts/deployments/${name}.json is missing, so nothing can be replaced.`);
  console.log(`\nCreating a new ${only} contract for the ${name}…`);
  const { directory } = deployment;
  const makers = {
    mandate: () => createMandate(directory),
    onePerNumber: () => createOnePerNumber(name, directory),
    telegram: () => createTelegram(name, directory),
    practice: () => createPretend("practice", directory),
  };
  deployment[only] = await makers[only]();
  await writeDeployment(name, deployment);
  console.log(`  ${EXPLORER}/contract/${contractOf(deployment, only)}
  Wrote contracts/deployments/${name}.json.`);
}

async function deploy(name) {
  const key = await lookupKeys[name]();
  console.log(`\nCreating the ${name} contracts…`);
  const directory = await create(
    "directory",
    directoryArgs({
      lookupKey: core.uncompressedPublicKey(key.publicKey),
      keyVersion: key.keyVersion,
    }),
  );
  const pay = await create("pay", payArgs({ directory, assets, oracle: PRICES }));
  const mandate = await createMandate(directory);
  const onePerNumber = await createOnePerNumber(name, directory);
  const telegram = await createTelegram(name, directory);
  const practice = name === "demo" ? await createPretend("practice", directory) : null;

  console.log("Linking the sample number…");
  const number = core.SAMPLE_NUMBER;
  const mode = key.keyVersion === 0 ? "bls-test-key" : "bls";
  const identifier = core.identifierForNumber(number, key.secretKey, key.keyVersion, mode);
  const owner = Keypair.random();
  await fund(owner.publicKey());
  const deployment = { directory, pay, assets };
  const days = SAMPLE_DAYS;
  const { hash } = await linkNumber(ledger, deployment, { attester, owner, identifier, days });
  const record = await readRecord(ledger, deployment, identifier, attester.publicKey());
  if (record?.owner !== owner.publicKey()) fail("the sample number cannot be read back.");

  await writeDeployment(name, {
    network: "testnet",
    rpcUrl: RPC_URL,
    directory,
    pay,
    mandate,
    onePerNumber,
    oracle: { prices: PRICES },
    assets,
    attester: attester.publicKey(),
    telegram,
    ...(practice && { practice }),
    lookupKeyVersion: key.keyVersion,
    lookupPublicKey: core.publicKeyHex(key),
    deployedAt: new Date().toISOString(),
    sample: { number, owner: owner.publicKey(), tx: hash },
  });
  console.log(`  Directory      ${EXPLORER}/contract/${directory}
  Pay            ${EXPLORER}/contract/${pay}
  Mandate        ${EXPLORER}/contract/${mandate}
  One per number ${EXPLORER}/contract/${onePerNumber}
  Real numbers   ${EXPLORER}/contract/${telegram.contractId}
  Practice       ${practice ? `${EXPLORER}/contract/${practice.contractId}` : "none"}
  Sample number  ${EXPLORER}/tx/${hash}
  Wrote contracts/deployments/${name}.json.`);
}

for (const name of wanted) {
  await (only ? replace(name) : deploy(name)).catch((err) => fail(err.message));
}
console.log(`
Done. Run \`pnpm chain:keepalive\` within seven days, or the network archives what is new here.
\`pnpm chain:setup\` points this machine at the sandbox.`);
