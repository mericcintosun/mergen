#!/usr/bin/env node
// Keeps the Mergen contracts stored on Stellar TESTNET: the sandbox and the demo.
//
// Stellar stores a contract for a limited time. When the time runs out the contract is
// archived, and the next caller has to pay to restore it before it answers again. Each of our
// contracts has a `keepalive` function that anyone may call: it extends the stored lifetime of
// the contract and its code to the longest the network allows (180 days).
//
// This script calls it from a throwaway account that Friendbot funds. It needs no key of the
// project, so anyone can run it. Once a month is plenty.
//
// Run: pnpm chain:keepalive
// Testnet only: no flag changes the network.

import { CONTRACTS, contractOf, readDeployment } from "./lib/contracts.mjs";
import { call, ledgerOf } from "./lib/ledger.mjs";
import { EXPLORER, TESTNET, fund } from "./lib/settings.mjs";
import { stellar } from "./lib/stellar.mjs";

const { Keypair } = stellar;
const LEDGER_SECONDS = 5;
/** The most one extension may cost, in test XLM. Half a year of storage for 20 KB is about 250. */
const CAP = 1_000;

function fail(message) {
  console.error(`\nStopped: ${message}`);
  process.exit(1);
}

const ledger = ledgerOf(TESTNET);
const payer = Keypair.random();
console.log("Getting test money for a throwaway account…");
await fund(payer.publicKey()).catch((err) => fail(err.message));

/** A ledger number as a date, from the pace of the network. */
function dateOf(at, latest) {
  const date = new Date(Date.now() + (at - latest) * LEDGER_SECONDS * 1000);
  return `${date.toISOString().slice(0, 10)} (ledger ${at})`;
}

/**
 * The example has no `keepalive` of its own: it is as small as it can be. Everybody may extend
 * any entry with a plain operation, and for a contract that means its instance and its code.
 */
async function extend(name, id) {
  if (name !== "onePerNumber") return ledger.send(payer, [call(id, "keepalive", [])], CAP);
  return ledger.extend(payer, id, CAP);
}

let failed = 0;
for (const deployment of ["sandbox", "demo"]) {
  const contracts = await readDeployment(deployment);
  if (!contracts) fail(`contracts/deployments/${deployment}.json is missing.`);
  for (const name of Object.keys(CONTRACTS)) {
    const id = contractOf(contracts, name);
    if (!id) continue;
    console.log(`\n${deployment} ${name}  ${id}`);
    try {
      const latest = (await ledger.server.getLatestLedger()).sequence;
      const before = await ledger.codeOf(id);
      if (!before?.untilLedger) {
        throw new Error("it is not stored any more (archived, or the network was reset)");
      }
      const { hash } = await extend(name, id);
      const after = await ledger.codeOf(id);
      const [from, to] = [before, after].map(({ untilLedger }) => dateOf(untilLedger, latest));
      console.log(`  stored until  ${from}  ->  ${to}`);
      console.log(`  ${EXPLORER}/tx/${hash}`);
    } catch (err) {
      failed += 1;
      console.log(`  not extended: ${err?.message ?? "error"}`);
    }
  }
}

if (failed > 0) fail(`${failed} of the contracts could not be extended.`);
console.log("\nAll contracts are stored for the longest testnet allows.");
