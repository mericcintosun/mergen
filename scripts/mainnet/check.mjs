#!/usr/bin/env node
// Looks after Mergen on Stellar's main network, without any key: reads only.
//
// It asks the directory contract who has the linked number, asks the host the way a wallet
// does, and looks how long Stellar still stores the two contracts. Anything that is not as
// contracts/deployments/mainnet.json says makes it exit with 1, so a schedule can raise the
// alarm (.github/workflows/mainnet.yml runs it every six hours).
//
// Run: pnpm mainnet:check
// With --rehearse it looks at the last rehearsal instead. The test network stores a new contract
// for about 7 days only, so there it always reports the contracts.

import { readRecord } from "../lib/contracts.mjs";
import { ledgerOf } from "../lib/ledger.mjs";
import { askOnline } from "./host.mjs";
import { profileFor } from "./profile.mjs";
import { readState } from "./vault.mjs";

/** Below this many days something has to be done: extend the storage, or link again. */
const MIN_DAYS = 14;
const LEDGER_SECONDS = 5;

const profile = profileFor(process.argv.includes("--rehearse"));
const state = await readState(profile);
if (!state?.sample || !state.host) {
  console.log(`Nothing to look at on ${profile.title}`);
  process.exit(0);
}

const { sample, host, attester } = state;
const problems = [];
function check(ok, what) {
  console.log(`${ok ? "ok      " : "PROBLEM "}${what}`);
  if (!ok) problems.push(what);
}
const days = (ms) => Math.floor(ms / 86_400_000);

const ledger = ledgerOf(profile);
await ledger.checkNetwork();

// 1. The directory, through more than one RPC server: they must all name the same owner.
for (const rpcUrl of profile.rpcUrls) {
  const through = ledgerOf({ ...profile, rpcUrls: [rpcUrl] });
  const record = await readRecord(through, state, sample.identifier, attester).catch(() => null);
  const live = record && record.expiresAt * 1000 > Date.now();
  const owner = live ? record.owner : "nobody";
  check(owner === sample.owner, `the directory through ${new URL(rpcUrl).host}: ${owner}`);
}
const left = days(Date.parse(sample.expiresAt) - Date.now());
check(left >= MIN_DAYS, `the link lasts ${left} more days`);

// 2. The host, asked the way a wallet asks it.
if (profile.host) {
  const answer = await askOnline(host.domain, sample.number);
  const said = answer.problem ?? `it answers ${answer.status} with ${answer.account ?? "nobody"}`;
  check(answer.account === sample.owner, `${host.domain}: ${said}`);
  check(!answer.memo, "the answer has no memo");
} else {
  console.log("skipped the host: the rehearsal ran it in its own process");
}

// 3. How long Stellar still stores the contracts.
const { sequence: latest } = await ledger.server.getLatestLedger();
for (const name of ["directory", "pay"]) {
  const found = await ledger.codeOf(state[name]);
  const kept = found ? days((found.untilLedger - latest) * LEDGER_SECONDS * 1000) : 0;
  check(kept >= MIN_DAYS, `the ${name} contract is stored for about ${kept} more days`);
}

if (problems.length > 0) {
  console.error(`\n${problems.length} thing(s) need a look. See scripts/mainnet/README.md.`);
  process.exit(1);
}
console.log("\nEverything is as it should be.");
