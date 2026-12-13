#!/usr/bin/env node
// Checks that the contracts on Stellar TESTNET are the code in this repository.
//
// It builds both contracts from the source in this checkout, downloads the code the network
// holds for each contract in contracts/testnet.json, and compares the SHA-256 of the two.
// They are the same bytes when the source here is what was deployed.
//
// The build needs Rust and the `stellar` CLI. Without them this compares with the last local
// build, if there is one, and says so; with no build at all it prints the hashes the network
// holds and says that nothing could be compared.
//
// Reads only: no key, no account, no fee.
//
// Run: pnpm chain:verify
// Exit code: 0 both contracts match, 1 one differs, 2 nothing built here to compare with.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { EXPLORER, RPC_URL } from "./lib/settings.mjs";
import { stellar } from "./lib/stellar.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const at = (...parts) => join(root, ...parts);
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

function fail(message) {
  console.error(`\nStopped: ${message}`);
  process.exit(1);
}

let deployment;
try {
  deployment = JSON.parse(await readFile(at("contracts/testnet.json"), "utf8"));
} catch {
  fail("contracts/testnet.json is missing, so there is no deployment to check.");
}

const CONTRACTS = [
  { name: "directory", id: deployment.directory, file: "mergen_directory.wasm" },
  { name: "pay", id: deployment.pay, file: "mergen_pay.wasm" },
];

const server = new stellar.rpc.Server(deployment.rpcUrl ?? RPC_URL);
const built = (file) => at("contracts/target/wasm32v1-none/release", file);

/** Builds both contracts from this checkout. False when Rust or the Stellar CLI is missing. */
function buildHere() {
  const has = (cmd) => spawnSync(cmd, ["--version"], { stdio: "ignore" }).status === 0;
  if (!has("stellar") || !has("cargo")) return false;
  console.log("Building both contracts from this checkout…");
  const done = spawnSync("stellar", ["contract", "build"], {
    cwd: at("contracts"),
    encoding: "utf8",
  });
  if (done.status !== 0) {
    console.error(done.stderr || done.stdout);
    fail("the contracts in this checkout did not build.");
  }
  return true;
}

/** The SHA-256 of the file a local build made, or null when there is no such file. */
async function builtHere(file) {
  try {
    return sha256(await readFile(built(file)));
  } catch {
    return null;
  }
}

const fresh = buildHere();

let differs = 0;
let compared = 0;

for (const contract of CONTRACTS) {
  let onStellar;
  try {
    onStellar = sha256(await server.getContractWasmByContractId(contract.id));
  } catch {
    fail(`Stellar testnet did not return the code of the ${contract.name} contract.`);
  }
  const local = await builtHere(contract.file);
  const verdict = local === null ? "not built here" : local === onStellar ? "same" : "DIFFERENT";
  if (local !== null) compared += 1;
  if (local !== null && local !== onStellar) differs += 1;

  console.log(`\n${contract.name}  ${contract.id}`);
  console.log(`  ${EXPLORER}/contract/${contract.id}`);
  console.log(`  on Stellar testnet  ${onStellar}`);
  console.log(`  built here          ${local ?? "-"}  ${verdict}`);
}

console.log("");
if (differs > 0) {
  console.log("The code on Stellar testnet is NOT what this checkout builds.");
  process.exit(1);
}
if (compared < CONTRACTS.length) {
  console.log(
    "Nothing to compare with: Rust and the Stellar CLI are needed to build the contracts here.",
  );
  process.exit(2);
}
if (fresh) {
  console.log("Both contracts on Stellar testnet are byte for byte what this checkout builds.");
} else {
  const when = (await stat(built(CONTRACTS[0].file))).mtime.toISOString().slice(0, 16);
  console.log(
    `Both contracts on Stellar testnet match the last local build (made ${when.replace("T", " ")} UTC).\n` +
      "Rust or the Stellar CLI is missing here, so the source was not built again for this check.",
  );
}
