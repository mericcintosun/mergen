// Pays the people in people.csv one by one, on Stellar's test network.
//
//   node payout.mjs --dry-run    looks everybody up and sends nothing
//   node payout.mjs              pays from a new wallet with free test money
//
// What to notice: the file holds phone numbers and no addresses, so it stays right when
// somebody changes wallets. And the second run knows everybody from the first: if a number
// has gone to somebody else in between, that line is not paid.

import { readFile, writeFile } from "node:fs/promises";
import { Keypair } from "@stellar/stellar-sdk";
import {
  TESTNET,
  TESTNET_DEPLOYMENT,
  checkPerson,
  createGuestKeys,
  payPhoneNumber,
  picturesInWords,
  resolvePhone,
  signWithKey,
} from "@mergenpay/sdk";

if (process.argv.includes("--help")) {
  console.log("node payout.mjs [--dry-run]   reads people.csv next to it");
  process.exit(0);
}
const dryRun = process.argv.includes("--dry-run");
const here = (name) => new URL(name, import.meta.url);

const [, ...rows] = (await readFile(here("people.csv"), "utf8")).trim().split("\n");
const people = rows.map((row) => {
  const [name, number, amount, ...note] = row.split(",");
  return { name, number, amount, note: note.join(",") };
});

// What we remember about everybody we have paid: their mark and their wallet. Not secret.
const known = JSON.parse(await readFile(here("known.json"), "utf8").catch(() => "{}"));

if (dryRun) {
  for (const { name, number, amount } of people) {
    const found = await resolvePhone(number);
    const who =
      found.status === "found"
        ? `${picturesInWords(found.record.mark)} (${checkPerson(found.record, known[number])})`
        : found.status;
    console.log(`${name.padEnd(8)} ${amount.padStart(6)} USDC   ${who}`);
  }
  console.log("\nNothing was sent.");
  process.exit(0);
}

// Your own payer goes here. This one is made on the spot, with free test money.
const dollars = TESTNET_DEPLOYMENT.assets.find((asset) => asset.code === "USDC");
const { payer } = process.env.MERGEN_SECRET
  ? { payer: Keypair.fromSecret(process.env.MERGEN_SECRET) }
  : await createGuestKeys({ ...TESTNET, dollars });

for (const { name, number, amount, note } of people) {
  const result = await payPhoneNumber({
    number,
    amount,
    note,
    from: payer.publicKey(),
    signTransaction: signWithKey(payer),
    known: known[number],
    // Nobody is here to ask, so the rule is written down: never pay somebody else.
    confirm: ({ person }) => person !== "someone_else",
  });
  if (result.status === "paid") {
    const { mark, owner } = result.record;
    known[number] = { mark, owner };
    // Written down at once: a run that is stopped half way must not forget whom it paid, or
    // the next run could not tell that a number has gone to somebody else.
    await writeFile(here("known.json"), `${JSON.stringify(known, null, 2)}\n`);
    console.log(`${name}: paid ${amount} USDC. ${result.explorerUrl}`);
  } else if (result.status === "unknown") {
    // Sent, and nobody could say how it ended. Look it up: do not simply run this again.
    console.log(`${name}: not known yet. ${result.explorerUrl}`);
  } else {
    // "failed": Stellar took the payment and refused it, so the network fee is gone.
    const what = result.reason === "failed" ? "not paid" : "nothing was sent";
    console.log(`${name}: ${what}. ${result.message}`);
  }
}
