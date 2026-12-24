#!/usr/bin/env node
// Makes the payments of standing orders that are due, on Stellar TESTNET.
//
// Nothing on Stellar starts by itself. When a payment of a standing order is due, somebody has to
// call `run` of the mandate contract. Anybody may: it pays the person and the amount that the
// payer approved, once per period, and refuses everything else. So this script needs no key of
// the project. A throwaway account that Friendbot funds pays the fees.
//
// It finds the orders in public history (scripts/lib/orders.mjs), asks the contract about each of
// them, and runs those that are due, each once. A payment that cannot go out now, for example
// because the number's link has ended, is not lost. It waits, at most until the one after it is
// due. .github/workflows/orders.yml runs this twice a day for the public site.
//
// Run: pnpm chain:orders                 the sandbox: for `pnpm dev`, CI and contributors
//      pnpm chain:orders demo            what the public site uses
//      pnpm chain:orders sandbox demo
//      pnpm chain:orders demo --dry      only says what is due, and sends nothing
//
// It prints counts and links to transactions, never a number, an identifier or the id of an
// order. Testnet only: no flag changes the network.

import { readDeployment } from "./lib/contracts.mjs";
import { args, call, ledgerOf } from "./lib/ledger.mjs";
import { counted, findOrders, payEach, stateOf } from "./lib/orders.mjs";
import { EXPLORER, TESTNET, fund } from "./lib/settings.mjs";
import { stellar } from "./lib/stellar.mjs";

const { Keypair } = stellar;
/** The most one payment may cost in fees, in test XLM. */
const CAP = 1;
/** How many orders are read at the same time. The server is a public one. */
const AT_ONCE = 5;

function fail(message) {
  console.error(`\nStopped: ${message}`);
  process.exit(1);
}

const wanted = process.argv.slice(2);
const flag = wanted.indexOf("--dry");
const dry = flag >= 0;
if (dry) wanted.splice(flag, 1);
if (wanted.length === 0) wanted.push("sandbox");
for (const name of wanted) {
  if (name !== "sandbox" && name !== "demo") fail(`there is no deployment called "${name}".`);
}

const ledger = ledgerOf(TESTNET);
await ledger.checkNetwork().catch((err) => fail(err.message));

/** The throwaway account, made when the first payment is due. Most of the time there is none. */
let payer = null;
async function account() {
  if (payer) return payer;
  console.log("  Getting test money for a throwaway account…");
  const key = Keypair.random();
  await fund(key.publicKey()).catch((err) => fail(err.message));
  return (payer = key);
}

/** One order as the contract has it. A public server misses a request now and then. */
async function read(mandate, id) {
  const get = () => ledger.read(mandate, "get_order", [args.u64(id)]);
  const order = await get()
    .catch(get)
    .catch(() => undefined);
  const state = order === undefined ? "unread" : stateOf(order, Date.now() / 1000);
  return { id, state, since: Number(order?.next_at ?? 0) };
}

async function readAll(mandate, ids) {
  const orders = [];
  for (let i = 0; i < ids.length; i += AT_ONCE) {
    const some = ids.slice(i, i + AT_ONCE).map((id) => read(mandate, id));
    orders.push(...(await Promise.all(some)));
  }
  return orders;
}

/** Whether the contract would pay this order now. Nothing is sent, and a no comes as an error. */
const ask = (mandate, id) => ledger.read(mandate, "run", [args.u64(id)]);

/** Pays one. It asks first, so that an account is made only for a payment that can go out. */
async function pay(mandate, id) {
  await ask(mandate, id);
  const tx = await ledger.sign(await account(), [call(mandate, "run", [args.u64(id)])], CAP);
  try {
    return (await ledger.submit(tx)).hash;
  } catch (err) {
    // A ledger says only that the call failed. Asked again, the contract says why: most of the
    // time somebody else made this payment within the same seconds.
    if (err.hash) err.code = (await ledger.refusalOf(tx).catch(() => null)) ?? undefined;
    throw err;
  }
}

let problems = 0;
for (const name of wanted) {
  const deployment = await readDeployment(name);
  if (!deployment?.mandate) fail(`contracts/deployments/${name}.json names no mandate contract.`);
  const { mandate } = deployment;
  console.log(`\n${name}  ${mandate}`);

  const { ids, missing } = await findOrders(ledger.server, mandate);
  for (const problem of missing) console.log(`  The list may not be complete: ${problem}.`);
  const orders = await readAll(mandate, ids);
  const {
    gone = 0,
    over = 0,
    later = 0,
    due = 0,
    unread = 0,
  } = counted(orders.map((o) => o.state));
  console.log(
    `  ${ids.length} orders were made. ${gone + over} have ended, ${later} are not due yet, ` +
      `${due} are due.`,
  );
  if (unread > 0) console.log(`  ${unread} could not be read.`);

  // The one that has waited longest first: a payer may not have the money for all of them.
  const waiting = orders.filter((o) => o.state === "due").sort((a, b) => a.since - b.since);
  const outcomes = await payEach(
    waiting.map(({ id }) => id),
    (id) => (dry ? ask : pay)(mandate, id),
  );
  const of = (kind) => outcomes.filter(({ how }) => how === kind);
  if (dry && of("paid").length > 0) console.log(`  ${of("paid").length} can go out now.`);
  if (!dry) for (const { hash } of of("paid")) console.log(`  Paid: ${EXPLORER}/tx/${hash}`);
  for (const { hash } of of("settled")) {
    console.log(`  Somebody else was faster.${hash ? ` ${EXPLORER}/tx/${hash}` : ""}`);
  }
  for (const [why, count] of Object.entries(counted(of("waits").map((o) => o.why)))) {
    console.log(`  Waiting: ${count}, because ${why}.`);
  }
  for (const { why, hash } of of("failed")) {
    console.log(`  FAILED: ${why}${hash ? ` ${EXPLORER}/tx/${hash}` : ""}`);
  }
  problems += missing.length + unread + of("failed").length;
}

if (problems > 0) {
  fail("not everything could be read or paid. What is due stays due, so run it again later.");
}
console.log(dry ? "\nNothing was sent." : "\nEverything that could be paid is paid.");
