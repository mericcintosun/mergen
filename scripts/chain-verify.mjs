#!/usr/bin/env node
// Checks that the contracts on Stellar are the code in this repository: those of the sandbox
// and the demo on TESTNET, and those on the main network once contracts/deployments/mainnet.json
// is there.
//
// It builds the contracts from the source in this checkout, downloads the code the network
// holds for each one, and compares the SHA-256 of the two. They are the same bytes when the
// source here is what was deployed.
//
// The build needs Rust and the `stellar` CLI. Without them this compares with the last local
// build, if there is one, and says so; with no build at all it prints the hashes the network
// holds and says that nothing could be compared.
//
// The bytes depend on the machine that builds them. The deployed contracts were built on a Mac
// with Apple silicon, and every such Mac builds the same bytes (CI does it for every commit).
// On Linux three of the contracts come out with the same size and other bytes from the same
// source: this script then says which ones it confirmed and which ones it could not.
//
// Two contracts of the demo have the same code: the one that vouches for real numbers, and the
// practice contract, which believes a key that everybody knows. So the bytes do not say which is
// which. What each of them was set up with does, and that is compared too, on every machine.
//
// Reads only: no key, no account, no fee.
//
// Run: pnpm chain:verify
// Exit code: 0 all contracts match, 1 one differs, 2 nothing built here to compare with,
// 3 some match and the others cannot be compared on this kind of machine.

import { stat } from "node:fs/promises";
import {
  CONTRACTS,
  buildContracts,
  builtCode,
  builtFile,
  contractOf,
  readDeployment,
} from "./lib/contracts.mjs";
import { PRETEND_KEY } from "../packages/telegram-proof/src/pretend-telegram.ts";
import { ledgerOf, sha256 } from "./lib/ledger.mjs";
import { EXPLORER, RPC_URL, TESTNET } from "./lib/settings.mjs";
import { stellar } from "./lib/stellar.mjs";

const PUBLIC_EXPLORER = "https://stellar.expert/explorer/public";
/** Builds the contracts on a Mac with Apple silicon and runs this script, for every commit. */
const CI = "https://github.com/mericcintosun/mergen/actions/workflows/ci.yml";
const DEPLOYMENTS = [
  { name: "sandbox", title: "the sandbox on Stellar testnet", explorer: EXPLORER },
  { name: "demo", title: "the demo on Stellar testnet", explorer: EXPLORER },
  { name: "mainnet", title: "Stellar's main network", explorer: PUBLIC_EXPLORER },
];

function fail(message) {
  console.error(`\nStopped: ${message}`);
  process.exit(1);
}

console.log("Building the contracts from this checkout…");
const problem = buildContracts();
if (problem && problem !== "missing") fail(`they did not build.\n${problem}`);

const local = {};
for (const name of Object.keys(CONTRACTS)) {
  const code = await builtCode(name);
  local[name] = code && sha256(code);
}

/** The contracts that check a login, and whether each has to believe the pretend Telegram. */
const LOGINS = {
  sandbox: { telegram: true },
  demo: { telegram: false, practice: true },
};

/**
 * What a contract that checks logins was set up with, in words, or what is wrong with it. Nobody
 * can change it afterwards. One that vouches for real numbers must never know the public key.
 */
async function setUpOf(deployment, name, contracts) {
  const { contractId, app } = contracts[name];
  const config = await ledgerOf(TESTNET)
    .read(contractId, "config")
    .catch(() => null);
  if (!config) fail(`the network did not say what ${name} was set up with (${contractId}).`);
  const pretend = Buffer.from(config.telegram_key).equals(Buffer.from(PRETEND_KEY));
  const whose = pretend ? "the key that everybody knows" : "a key that is not the pretend one";
  const right =
    config.directory === contracts.directory &&
    String(config.app) === app &&
    pretend === LOGINS[deployment][name];
  if (!right) fail(`${name} of the ${deployment} was set up with something else (${whose}).`);
  return `this directory, app ${app}, ${whose}`;
}

/** The kind of machine the deployed contracts were built on. */
const builtLikeDeployed = process.platform === "darwin" && process.arch === "arm64";

const checked = [];
let same = 0;
let differs = 0;
/** Built here to the same size as the code on Stellar, with other bytes, on another kind of machine. */
const otherOrder = new Set();
for (const { name: deployment, title, explorer } of DEPLOYMENTS) {
  const contracts = await readDeployment(deployment);
  // The main network has two of them, and nothing at all before the launch.
  const names = Object.keys(CONTRACTS).filter((name) => contractOf(contracts, name));
  if (names.length === 0) {
    if (deployment !== "mainnet") fail(`contracts/deployments/${deployment}.json is missing.`);
    continue;
  }
  console.log(`\n${title[0].toUpperCase()}${title.slice(1)}`);
  checked.push(title);
  const server = new stellar.rpc.Server(contracts.rpcUrl ?? RPC_URL);
  for (const name of names) {
    const id = contractOf(contracts, name);
    const code = await server.getContractWasmByContractId(id).catch(() => null);
    const there = code && sha256(code);
    if (!there) fail(`the network did not return the code of ${name} (${id}).`);
    const here = local[name];
    const sameSize = (await builtCode(name))?.length === code.length;
    const elsewhere = Boolean(here) && here !== there && sameSize && !builtLikeDeployed;
    const verdict = !here
      ? "not built here"
      : here === there
        ? "same"
        : elsewhere
          ? "same size, other bytes: cannot be compared on this machine"
          : "DIFFERENT";
    if (here === there) same += 1;
    else if (elsewhere) otherOrder.add(name);
    else if (here) differs += 1;
    console.log(`  ${name}  ${explorer}/contract/${id}`);
    console.log(`    on Stellar  ${there}`);
    console.log(`    built here  ${here ?? "-"}  ${verdict}`);
    if (name in (LOGINS[deployment] ?? {})) {
      console.log(`    set up with ${await setUpOf(deployment, name, contracts)}`);
    }
  }
}

console.log("");
if (differs > 0) fail("the code on Stellar is NOT what this checkout builds.");
if (otherOrder.size > 0) {
  console.log(
    `Confirmed here: ${same} contracts are byte for byte what this checkout builds.\n` +
      `Not confirmed here: ${[...otherOrder].join(" and ")}. The deployed contracts were built on a Mac with\n` +
      `Apple silicon. This machine (${process.platform} ${process.arch}) builds these with the same size and other\n` +
      "bytes from the same source, so their hashes cannot match here. On a Mac with Apple silicon\n" +
      "they do, and CI makes that comparison for every commit:\n" +
      CI,
  );
  process.exit(3);
}
if (same === 0) {
  console.log(
    "Nothing to compare with: building the contracts needs Rust and the Stellar CLI. CI has both,\n" +
      `and makes this comparison for every commit:\n${CI}`,
  );
  process.exit(2);
}
const where = checked.join(" and ");
if (problem === "missing") {
  const when = (await stat(builtFile("directory"))).mtime.toISOString().slice(0, 16);
  console.log(
    `All ${same} contracts match the last local build (made ${when.replace("T", " ")} UTC): ${where}.\n` +
      "Rust or the Stellar CLI is missing here, so the source was not built again for this check.",
  );
} else {
  console.log(`All ${same} contracts are byte for byte what this checkout builds: ${where}.`);
}
