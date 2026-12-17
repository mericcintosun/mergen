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
// Reads only: no key, no account, no fee.
//
// Run: pnpm chain:verify
// Exit code: 0 all contracts match, 1 one differs, 2 nothing built here to compare with.

import { stat } from "node:fs/promises";
import {
  CONTRACTS,
  buildContracts,
  builtCode,
  builtFile,
  readDeployment,
} from "./lib/contracts.mjs";
import { sha256 } from "./lib/ledger.mjs";
import { EXPLORER, RPC_URL } from "./lib/settings.mjs";
import { stellar } from "./lib/stellar.mjs";

const PUBLIC_EXPLORER = "https://stellar.expert/explorer/public";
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

const checked = [];
let same = 0;
let differs = 0;
for (const { name: deployment, title, explorer } of DEPLOYMENTS) {
  const contracts = await readDeployment(deployment);
  // The main network has two of them, and nothing at all before the launch.
  const names = Object.keys(CONTRACTS).filter((name) => contracts?.[name]);
  if (names.length === 0) {
    if (deployment !== "mainnet") fail(`contracts/deployments/${deployment}.json is missing.`);
    continue;
  }
  console.log(`\n${title[0].toUpperCase()}${title.slice(1)}`);
  checked.push(title);
  const server = new stellar.rpc.Server(contracts.rpcUrl ?? RPC_URL);
  for (const name of names) {
    const id = contracts[name];
    const there = await server.getContractWasmByContractId(id).then(sha256, () => null);
    if (!there) fail(`the network did not return the code of ${name} (${id}).`);
    const here = local[name];
    const verdict = !here ? "not built here" : here === there ? "same" : "DIFFERENT";
    if (here === there) same += 1;
    else if (here) differs += 1;
    console.log(`  ${name}  ${explorer}/contract/${id}`);
    console.log(`    on Stellar  ${there}`);
    console.log(`    built here  ${here ?? "-"}  ${verdict}`);
  }
}

console.log("");
if (differs > 0) fail("the code on Stellar is NOT what this checkout builds.");
if (same === 0) {
  console.log("Nothing to compare with: building the contracts needs Rust and the Stellar CLI.");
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
