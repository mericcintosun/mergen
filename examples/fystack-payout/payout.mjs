// Pays the people in people.csv by phone number, from a custody wallet at Fystack, on
// Stellar's test network.
//
//   node setup.mjs                once: makes the wallet and gives it free test XLM
//   node payout.mjs --dry-run     looks everybody up and sends nothing (needs no key)
//   node payout.mjs               pays, and follows what an earlier run asked for
//
// Exit codes: 0 done, 1 something failed, 2 not configured, 3 a payment waits for approval.

import { readFile } from "node:fs/promises";
import { TESTNET, explorerUrl, picturesInWords, resolvePhone } from "@mergenpay/sdk";
import { notConfigured, readConfig } from "./config.mjs";
import { decide, lookupOf, notFound, whyNot } from "./decide.mjs";
import { FINAL_STATUSES, FystackError, fystackClient } from "./fystack.mjs";
import { JOURNAL_FILE, keyFor, nextStep, openJournal } from "./journal.mjs";
import { readPeople } from "./people.mjs";

if (process.argv.includes("--help")) {
  console.log(
    "node payout.mjs [--dry-run]   reads people.csv, and .env and .env.wallet next to it",
  );
  process.exit(0);
}
const dryRun = process.argv.includes("--dry-run");
const here = new URL(".", import.meta.url);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const link = (kind, id) => explorerUrl(TESTNET.explorerUrl, kind, id);
const DASHBOARD =
  "https://enterprise-sandbox.fystack.io/: open Approvals, then Review. It asks for two-factor login.";
/** How long one run follows a withdrawal. The next run goes on where this one stopped. */
const FOLLOW_MS = 10 * 60_000;
/** How often a number is read again while its payment waits for approval. */
const READ_AGAIN_MS = 30_000;

console.log(
  "Test network. Each payment is an ordinary Stellar payment from your Fystack wallet. It skips " +
    "Mergen's pay contract, so Stellar does not check the number again during the payment.",
);
console.log("This program checks each number again right before it asks Fystack to pay.\n");

let people;
try {
  people = readPeople(await readFile(new URL("people.csv", here), "utf8"));
} catch (err) {
  console.log(`people.csv: ${err.message}. Nothing was sent.`);
  process.exit(1);
}

let fystack, journal, walletId, assetId, from;
if (!dryRun) {
  const { values, missing } = await readConfig(here);
  if (missing.length) {
    console.log(notConfigured(missing));
    process.exit(2);
  }
  ({ FYSTACK_WALLET_ID: walletId, FYSTACK_XLM_ASSET_ID: assetId } = values);
  from = values.FYSTACK_STELLAR_ADDRESS;
  if (!walletId || !assetId || !from) {
    console.log(
      "Not set up: run `npm run setup` once first. It makes the wallet. Nothing was sent.",
    );
    process.exit(2);
  }
  fystack = fystackClient({ apiKey: values.FYSTACK_API_KEY, apiSecret: values.FYSTACK_API_SECRET });
  journal = await openJournal(here);
}

// 1. Everybody, looked up once: the wallet behind each number and its three pictures.
const first = [];
for (const { name, number, amount } of people) {
  const lookup = await resolvePhone(number);
  first.push(lookup);
  const who =
    lookup.status === "found"
      ? `${picturesInWords(lookup.record.mark)}, wallet ${lookup.destination}`
      : notFound(lookup);
  console.log(`${name.padEnd(8)} ${amount.padStart(4)} XLM   ${who}`);
}
if (dryRun) {
  console.log("\nNothing was sent.");
  const unanswered = ({ status }) => status === "unavailable" || status === "rate_limited";
  process.exit(first.some(unanswered) ? 1 : 0);
}

try {
  const counted = await fystack.balance(walletId, assetId);
  console.log(`\nPaying from ${from}: Fystack counts ${counted} XLM.`);
} catch (err) {
  if (!(err instanceof FystackError)) throw err;
  console.log(`\n${err.message}`);
  if (err.status === 401 || err.status === 403) {
    console.log("Check FYSTACK_API_KEY and FYSTACK_API_SECRET in .env. Nothing was sent.");
    process.exit(1);
  }
}

let failed = false;
let waiting = false;

/**
 * Checks the number again and asks Fystack for one payment. Null if none was made, or if nobody
 * knows. `earlier` is what an earlier run wrote about this line: a payment that failed, or one
 * that it asked for and got no answer about.
 */
async function ask({ reference, name, number, amount }, before, earlier) {
  const open = earlier?.asked && !earlier.withdrawal ? earlier : null;
  // The final answers so far: a payment that failed, or a request that was refused. Fystack
  // wants a new key after each of them.
  const tries = (earlier?.tries ?? 0) + (earlier?.withdrawal ? 1 : 0);
  const then = open ? lookupOf(open) : before;
  const decision = decide(then, then.status === "found" ? await resolvePhone(number) : then);
  if (!decision.pay) {
    failed ||= decision.trouble === true || open !== null;
    console.log(
      open
        ? `${name}: not known. An earlier run asked for this and got no answer. ${decision.reason} ` +
            `If it is in the dashboard, do NOT approve it.\n  ${DASHBOARD}`
        : `${name}: nothing was sent. ${decision.reason}`,
    );
    return null;
  }
  console.log(`${name}: checked again just now. The same person, in the same wallet.`);
  // A payment without an answer is asked for again exactly as it was.
  const entry = open ?? {
    key: keyFor(walletId, reference, tries),
    tries,
    wallet: walletId,
    asked: new Date().toISOString(),
    number,
    amount,
    destination: decision.destination,
    mark: before.record.mark,
  };
  // Written down before Fystack hears of it, so a run that stops here is not forgotten.
  await journal.set(reference, entry);
  let withdrawal;
  try {
    // One key for this one withdrawal: asking again with it never pays twice.
    withdrawal = await fystack.requestWithdrawal(
      entry.wallet ?? walletId,
      { assetId, amount: entry.amount, recipientAddress: entry.destination },
      entry.key,
    );
  } catch (err) {
    if (!(err instanceof FystackError)) throw err;
    failed = true;
    if (err.maybeMade || open) {
      console.log(`${name}: not known. ${err.message} Run this again: it never pays twice.`);
    } else if (err.status === 422 && /idempotency/i.test(err.message)) {
      // Fystack knows this line with another amount or address, and payouts.json has lost it.
      if (earlier) await journal.set(reference, earlier);
      else await journal.remove(reference);
      console.log(
        `${name}: nothing was asked now. An earlier run asked for "${reference}" with another ` +
          `amount or address, and ${JOURNAL_FILE} does not have it any more. Look in the ` +
          `dashboard. A new payment needs a new reference.\n  ${DASHBOARD}`,
      );
    } else {
      // A refusal is final, and nothing was made.
      await journal.set(reference, { tries: tries + 1 });
      console.log(`${name}: nothing was sent. ${err.message}`);
    }
    return null;
  }
  if (!withdrawal?.id) {
    failed = true;
    console.log(`${name}: Fystack's answer names no withdrawal. Look in the dashboard.`);
    return null;
  }
  const asked = { ...entry, withdrawal: withdrawal.id, status: withdrawal.status };
  await journal.set(reference, asked);
  console.log(`${name}: Fystack withdrawal ${asked.withdrawal}: ${asked.status}`);
  return asked;
}

/** Follows a withdrawal until it ends, or for FOLLOW_MS. Reads the number while it waits. */
async function follow({ reference, name, number: listed }, entry) {
  // The number that was looked up for this payment, whatever the line says now.
  const number = entry.number ?? listed;
  let now = entry;
  let said = null;
  let readAgain = 0;
  for (const until = Date.now() + FOLLOW_MS; ; await sleep(4000)) {
    const answer = await fystack
      .withdrawal(entry.wallet ?? walletId, entry.withdrawal)
      .catch((err) => {
        // One look that failed says nothing about the payment: look again.
        if (err instanceof FystackError && Date.now() < until) return null;
        throw err;
      });
    if (!answer) continue;
    const hash = answer.transaction?.tx_hash ?? answer.tx_hash;
    if (answer.status !== now.status || hash !== now.hash) {
      if (answer.status !== now.status) console.log(`${name}: ${answer.status}`);
      now = { ...entry, status: answer.status, hash };
      await journal.set(reference, now);
    }
    if (FINAL_STATUSES.has(now.status) || Date.now() > until) return now;
    if (now.status !== "PENDING_APPROVAL" || Date.now() < readAgain) continue;

    // It waits for a person, and the number may change hands meanwhile: read it again.
    readAgain = Date.now() + READ_AGAIN_MS;
    const no = whyNot(entry, await resolvePhone(number));
    const say = no ? `do NOT approve this, cancel it. ${no}` : "waits for somebody to approve it.";
    if (say !== said) console.log(`${name}: ${say}\n  ${DASHBOARD}`);
    said = say;
  }
}

// 2. One by one: check again, ask Fystack for the money, follow it to the end.
for (const [index, person] of people.entries()) {
  const { reference, name, number, amount } = person;
  let entry = await journal.get(reference);
  const step = nextStep(entry);
  if (step !== "ask" && (entry.amount !== amount || (entry.number ?? number) !== number)) {
    // One reference is one payment. A line that was changed later does not make another.
    failed = true;
    console.log(
      `${name}: this line was changed after "${reference}" was asked for. That was ` +
        `${entry.amount} XLM to ${entry.destination}. A new payment needs a new reference.`,
    );
    if (step === "done") continue;
  }
  if (step === "look") {
    failed = true;
    console.log(
      `${name}: not known. A run more than 23 hours ago asked for this and got no answer. Look ` +
        `in the dashboard. If it is there, write its id as "withdrawal" into "${reference}" in ` +
        `${JOURNAL_FILE}. Only if it is not there, take "${reference}" out. Then run this again. ` +
        `Nothing was asked now.\n  ${DASHBOARD}`,
    );
    continue;
  }
  if (step === "ask" || step === "ask again") entry = await ask(person, first[index], entry);
  else console.log(`${name}: asked for in an earlier run, so nothing new was asked.`);
  if (!entry) continue;

  if (step !== "done") {
    try {
      entry = await follow(person, entry);
    } catch (err) {
      if (!(err instanceof FystackError)) throw err;
      console.log(`${name}: ${err.message}`);
    }
  }
  if (entry.status === "SUCCESS") {
    const proof = entry.hash ? link("tx", entry.hash) : link("account", entry.destination);
    console.log(`${name}: paid ${entry.amount} XLM. ${proof}`);
  } else if (FINAL_STATUSES.has(entry.status)) {
    failed = true;
    console.log(`${name}: not paid. Fystack says ${entry.status}.`);
  } else {
    waiting = true;
    console.log(`${name}: not finished: ${entry.status}. Run this again to go on.`);
  }
}

// 3. What an earlier run asked for and the list does not have any more: it can still be paid.
const listed = new Set(people.map((person) => person.reference));
for (const [reference, entry] of await journal.all()) {
  if (listed.has(reference) || !(entry.asked || entry.withdrawal)) continue;
  if (FINAL_STATUSES.has(entry.status)) continue;
  const now = entry.withdrawal
    ? await fystack.withdrawal(entry.wallet ?? walletId, entry.withdrawal).catch(() => null)
    : null;
  if (FINAL_STATUSES.has(now?.status)) {
    const hash = now.transaction?.tx_hash ?? now.tx_hash;
    await journal.set(reference, { ...entry, status: now.status, hash });
    console.log(`"${reference}" is not in people.csv any more. It ended: ${now.status}.`);
    continue;
  }
  waiting = true;
  console.log(
    `"${reference}" is not in people.csv any more, and still open: ${entry.amount} XLM to ` +
      `${entry.destination}. Look in the dashboard.\n  ${DASHBOARD}`,
  );
}

console.log(`\n${from}: ${link("account", from)}`);
process.exitCode = failed ? 1 : waiting ? 3 : 0;
