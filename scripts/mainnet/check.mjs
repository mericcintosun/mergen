#!/usr/bin/env node
// Looks after Mergen on Stellar's main network, without any key: reads only.
//
// It asks the directory contract who owns the linked number, asks the host the way a wallet
// does, and looks how long Stellar still stores the two contracts. Anything that is not as
// contracts/mainnet.json says makes it exit with 1, so a schedule can raise the alarm
// (.github/workflows/mainnet.yml runs it every six hours).
//
// Run: pnpm mainnet:check

import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { ledgerOf } from "./ledger.mjs";
import { at, profileFor } from "./profile.mjs";

/** Below this many days something has to be done: extend the storage, or link again. */
const MIN_DAYS = 14;
const LEDGER_SECONDS = 5;

const profile = profileFor(false);
let state;
try {
  state = JSON.parse(await readFile(profile.stateFile, "utf8"));
} catch {
  state = null;
}
if (!state?.number || !state?.host) {
  console.log("Nothing is on the main network yet.");
  process.exit(0);
}

const sdk = await import(pathToFileURL(at("packages/sdk/dist/index.js")).href);
const ledger = ledgerOf(profile, sdk);
const problems = [];
const check = (ok, what) => {
  console.log(`${ok ? "ok      " : "PROBLEM "}${what}`);
  if (!ok) problems.push(what);
};
const days = (ms) => Math.floor(ms / 86_400_000);

await ledger.checkNetwork();

// 1. The directory, through more than one RPC server: they must all name the same owner.
for (const rpcUrl of profile.rpcUrls) {
  const read = await sdk.readDirectory(state.number.identifier, {
    rpcUrl,
    networkPassphrase: profile.passphrase,
    contractId: state.directory,
    attester: state.attester,
  });
  const owner = read.status === "found" ? read.record.owner : read.status;
  check(owner === state.number.owner, `the directory through ${new URL(rpcUrl).host}: ${owner}`);
}
const left = days(Date.parse(state.number.expiresAt) - Date.now());
check(left >= MIN_DAYS, `the link lasts ${left} more days`);

// 2. The host, asked the way a wallet asks it.
const url = new URL(`https://${state.host.domain}/address`);
url.searchParams.set("q", `${state.number.e164}*${state.host.domain}`);
url.searchParams.set("type", "name");
const answer = await fetch(url, { signal: AbortSignal.timeout(15_000) }).then(
  async (res) => ({ status: res.status, body: await res.json().catch(() => null) }),
  (err) => ({ status: err.message, body: null }),
);
check(
  answer.status === 200 && answer.body?.account_id === state.number.owner,
  `${state.host.domain} answers ${answer.status} with ${answer.body?.account_id ?? "nothing"}`,
);
check(answer.body?.memo === undefined, "the answer has no memo");

// 3. How long Stellar still stores the contracts.
const latest = (await ledger.server.getLatestLedger()).sequence;
for (const name of ["directory", "pay"]) {
  const found = await ledger.codeOf(state[name]);
  const kept = found ? days((found.untilLedger - latest) * LEDGER_SECONDS * 1000) : 0;
  check(kept >= MIN_DAYS, `the ${name} contract is stored for about ${kept} more days`);
}

if (problems.length) {
  console.error(`\n${problems.length} thing(s) need a look. See scripts/mainnet/README.md.`);
  process.exit(1);
}
console.log("\nEverything is as it should be.");
