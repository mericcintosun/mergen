#!/usr/bin/env node
// Shows, on Stellar TESTNET, what Mergen promises about a number and the person behind it:
//
//   1. A person can change wallets and keep the number. A payment approved for the old wallet
//      fails after the move, a new one reaches the new wallet, and the pictures that stand for
//      the person stay the same.
//   2. A standing order is for the person, not for a wallet: made before the move, it pays the
//      new wallet.
//   3. One unlink stops every reader at once: the contract, the SDK lookup and the wallet
//      address service. A payment that was signed BEFORE the unlink does not pay afterwards.
//
// "Fails" means that Stellar put the transaction in a ledger and the call in it failed there,
// because the pay contract checks the number again inside the payment.
//
// It works the way the app does (through the number service, the SDK and the contracts), uses a
// made-up demo number, throwaway keys and test money, holds no secret of the project, and
// prints a link for every transaction, so that anyone can check the result on a public
// explorer. The payments are in test dollars when testnet's market is selling some, and in XLM
// otherwise.
//
// Run: pnpm chain:proof                  (with `pnpm dev` running)
//  or: MERGEN_ORIGIN=https://<site> pnpm chain:proof     (against a public deployment)

import { REFUSED, builtPackage, readDeployment } from "./lib/contracts.mjs";
import { ledgerOf } from "./lib/ledger.mjs";
import { EXPLORER, FRIENDBOT_URL, HORIZON_URL, TESTNET, fund } from "./lib/settings.mjs";
import { stellar } from "./lib/stellar.mjs";

const { Keypair, StrKey } = stellar;

// A public deployment serves everything from one origin; local dev uses one port per service.
const ORIGIN = process.env.MERGEN_ORIGIN?.replace(/\/+$/, "");
const ATTESTER_URL =
  process.env.ATTESTER_URL ?? (ORIGIN ? `${ORIGIN}/svc/attester` : "http://localhost:8792");
const PEPPER_URL =
  process.env.PEPPER_URL ?? (ORIGIN ? `${ORIGIN}/svc/pepper` : "http://localhost:8793");
const BRIDGE_URL = process.env.BRIDGE_URL ?? ORIGIN ?? "http://localhost:8791";
const FEDERATION_DOMAIN =
  process.env.FEDERATION_DOMAIN ?? (ORIGIN ? new URL(ORIGIN).host : "sandbox.localhost");
const AMOUNT = "1";
const NOTE = "Lunch, thanks";
const DAY = 86_400;

function fail(message) {
  console.error(`\nStopped: ${message}`);
  process.exit(1);
}

const core = await builtPackage("core").catch((err) => fail(err.message));
const sdk = await builtPackage("sdk").catch((err) => fail(err.message));

// ---- Which contracts does the running number service work with? Records are stored per
// attester, and every copy of this repository signs with one of its own.
const health = await fetch(`${ATTESTER_URL}/health`, { signal: AbortSignal.timeout(15_000) })
  .then((res) => res.json())
  .catch(() => null);
if (!health) {
  fail(`the number service at ${ATTESTER_URL} did not answer. Start \`pnpm dev\` first.`);
}
const deployments = await Promise.all(["sandbox", "demo"].map(readDeployment));
const deployment = deployments.find((known) => known && known.directory === health.contractId);
if (health.store !== "stellar" || !deployment) {
  fail(
    "the number service does not work with the contracts of contracts/deployments. " +
      "Run `pnpm chain:setup`, then start `pnpm dev` again.",
  );
}
if (typeof health.attester !== "string" || !StrKey.isValidEd25519PublicKey(health.attester)) {
  fail("the number service did not say which attester it signs with.");
}

const { rpcUrl } = deployment;
const places = {
  attesterUrl: ATTESTER_URL,
  pepperUrl: PEPPER_URL,
  directory: { rpcUrl, contractId: deployment.directory, attester: health.attester },
  pay: { payContractId: deployment.pay, assets: deployment.assets },
  lookupKey:
    deployment.lookupKeyVersion > 0
      ? core.lookupPublicKeyFromHex(deployment.lookupPublicKey, deployment.lookupKeyVersion)
      : core.TEST_LOOKUP_KEY,
};
const mandate = { ...places, mandateContractId: deployment.mandate };
const [xlm, usdc] = ["XLM", "USDC"].map((code) => deployment.assets.find((a) => a.code === code));
const ledger = ledgerOf(TESTNET);
const { horizon } = ledger;

// ---- The people: somebody with two wallets, and a payer.
console.log("Making a person with two wallets and a payer, with test money…");
const made = await sdk
  .createGuestKeys({ horizonUrl: HORIZON_URL, friendbotUrl: FRIENDBOT_URL, dollars: usdc })
  .catch((err) => fail(`${err.message}.`));
const { owner: oldWallet, payer } = made;
const newWallet = Keypair.random();
await fund(newWallet.publicKey()).catch((err) => fail(err.message));
const asset = made.dollars ? usdc : xlm;

/** What a wallet has of the asset, counted in the seventh decimal so that sums are exact. */
async function balanceOf(wallet) {
  return Math.round(((await ledger.balance(wallet.publicKey(), asset)) ?? 0) * 1e7);
}
const PAYMENT = Number(AMOUNT) * 1e7;

/**
 * A transaction as the public history keeps it, the failed ones included. Balances are read
 * from the same place, so once it is there they are up to date as well.
 */
async function inHistory(hash) {
  for (let i = 0; i < 40; i++) {
    const found = await horizon
      .transactions()
      .transaction(hash)
      .call()
      .catch(() => null);
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return fail(`the public history does not have ${hash}.`);
}

// ---- What is checked after every step.
const links = [];
const note = (what, hash) => links.push([what, hash]);
let wrong = 0;
function check(ok, what) {
  console.log(`  ${ok ? "ok     " : "WRONG  "} ${what}`);
  if (!ok) wrong += 1;
}

/** The three readers. Each answers with the wallet it found, "none" or "skipped". */
async function readers(number, identifier) {
  const onStellar = await sdk.readDirectory(identifier, places.directory);
  const lookup = await sdk.resolvePhone(number, places).catch(() => ({ status: "unavailable" }));
  const url = new URL("/address", BRIDGE_URL);
  url.searchParams.set("q", `${number}*${FEDERATION_DOMAIN}`);
  url.searchParams.set("type", "name");
  const wallets = await fetch(url, { signal: AbortSignal.timeout(8_000) })
    .then(async (res) => {
      if (res.status === 404) return "none";
      return res.ok ? (await res.json()).account_id : "skipped";
    })
    .catch(() => "skipped");
  return {
    "the contract on Stellar": onStellar.status === "found" ? onStellar.record.owner : "none",
    "the SDK lookup (the number stays on this machine)":
      lookup.status === "found"
        ? lookup.destination
        : lookup.status === "unavailable"
          ? "skipped"
          : "none",
    "the wallet address service (for other Stellar wallets)": wallets,
  };
}

/** All readers have to name this wallet, or none. One that is switched off counts for nothing. */
async function readersSay(number, identifier, wallet) {
  const expected = wallet?.publicKey() ?? "none";
  for (const [reader, answer] of Object.entries(await readers(number, identifier))) {
    if (answer === "skipped") console.log(`  skipped ${reader}`);
    else check(answer === expected, `${reader} ${wallet ? "finds it" : "finds nothing"}`);
  }
}

/** A payment to the number, signed and not sent. Stellar checks the number again when it runs. */
async function signPayment(to) {
  const payment = await sdk.prepareCheckedPayment({
    rpcUrl,
    payContractId: deployment.pay,
    attester: health.attester,
    identifier,
    from: payer.publicKey(),
    to: to.publicKey(),
    assetId: asset.contractId,
    amount: AMOUNT,
    note: NOTE,
    // The wallet has had the number for a moment only, so the payer has to accept that.
    acceptNewOwner: true,
    validForSeconds: 600,
  });
  payment.sign(payer);
  return payment;
}

/** Sends a payment that must arrive in `to`. */
async function mustPay(what, payment, to) {
  const before = await balanceOf(to);
  const { hash } = await sdk.submitSigned(rpcUrl, payment).catch((err) => {
    fail(`${what} did not go through (${err?.reason ?? "error"}).`);
  });
  note(what, hash);
  await inHistory(hash);
  // The payer pays the fee, so the wallet has exactly the amount more.
  check((await balanceOf(to)) - before === PAYMENT, `${AMOUNT} ${asset.code} arrived`);
}

const WHY = {
  [REFUSED.anotherWallet]: "the number leads to another wallet now",
  [REFUSED.notLinked]: "the number is not linked any more",
};

/**
 * Sends a payment that Stellar must put in a ledger as failed, for `reason`, and that moves
 * nothing. Turned away before any ledger would not count: that can happen to any payment.
 */
async function mustFail(what, payment, to, reason) {
  const before = await balanceOf(to);
  const hash = Buffer.from(payment.hash()).toString("hex");
  const outcome = await sdk.submitSigned(rpcUrl, payment).then(
    () => "it was paid",
    (err) => err?.reason ?? "error",
  );
  if (outcome !== "failed") fail(`${what} should have failed on the ledger: ${outcome}.`);
  const { successful } = await inHistory(hash);
  note(what, hash);
  const code = await ledger.refusalOf(payment);
  check(!successful && code === reason, `Stellar refused it: ${WHY[code] ?? `error ${code}`}`);
  check((await balanceOf(to)) === before, "no money moved");
}

// ---- 1. Link and pay.
console.log("\nLinking a demo number to the first wallet, in one approval…");
const link = await sdk.claimDemoNumber({ ...places, owner: oldWallet });
if (!link.ok) fail(`the link did not go through (${link.error}).`);
const { number, record } = link;
const { identifier, mark } = record;
note("Link", link.hash);
const pictures = core.picturesInWords(mark);
console.log(`  ${core.formatGrouped(number)} is linked. Stellar drew these pictures: ${pictures}.`);
await readersSay(number, identifier, oldWallet);

console.log("\nThe payer pays the number…");
await mustPay("Payment to the first wallet", await signPayment(oldWallet), oldWallet);
const arrivals = { horizon, account: oldWallet.publicKey(), ...places.pay };
const [arrived] = (await sdk.recentIncomingPayments(arrivals)).slice(-1);
check(arrived?.memo === NOTE, `the note came with it: ${arrived?.memo ?? "(none)"}`);

console.log("\nThe payer makes a standing order for the person behind the number…");
const order = await sdk
  .createOrder({
    ...mandate,
    from: payer.publicKey(),
    signer: payer,
    identifier,
    mark,
    assetId: asset.contractId,
    amount: AMOUNT,
    everySeconds: 30 * DAY,
    times: 3,
    firstAt: 0,
  })
  .catch((err) => fail(`the standing order was not made (${err?.reason ?? err?.message}).`));
note("Standing order", order.hash);
console.log("  Every month, three times. Nothing has been paid yet.");

// ---- 2. Another wallet, the same person.
console.log("\nThe payer signs a payment to the first wallet and keeps it…");
const forOldWallet = await signPayment(oldWallet);
console.log("The person moves the number to the second wallet. Both wallets approve…");
const move = await sdk.moveNumber({ ...places, identifier, from: oldWallet, to: newWallet });
if (!move.ok) fail(`the move did not go through (${move.error}).`);
note("Move", move.hash);
await readersSay(number, identifier, newWallet);
check(move.record.mark === mark, `the same person: ${core.picturesInWords(move.record.mark)}`);

console.log("\nSending the payment that was signed before the move…");
await mustFail("Payment signed before the move", forOldWallet, oldWallet, REFUSED.anotherWallet);
console.log("\nThe payer pays the same number again…");
await mustPay("Payment to the second wallet", await signPayment(newWallet), newWallet);

console.log("\nSomebody triggers the standing order, which is older than the move…");
const beforeRun = await balanceOf(newWallet);
const run = await sdk
  .runOrder({ ...mandate, id: order.id, from: payer.publicKey(), signer: payer })
  .catch((err) => fail(`the standing order did not pay (${err?.reason ?? err?.message}).`));
note("Standing order pays the second wallet", run.hash);
await inHistory(run.hash);
const paid = (await balanceOf(newWallet)) - beforeRun;
check(paid === PAYMENT, `it found the person in the second wallet: ${paid / 1e7} ${asset.code}`);

// ---- 3. Unlink.
console.log("\nThe payer signs one more payment and keeps it…");
const forUnlinked = await signPayment(newWallet);
console.log("The person unlinks the number. Nobody else signs…");
const unlink = await sdk.revokeNumber({ ...places, owner: newWallet, identifier });
if (!unlink.ok) fail(`the unlink did not go through (${unlink.error}).`);
note("Unlink", unlink.hash);
await readersSay(number, identifier, null);
console.log("\nSending the payment that was signed before the unlink…");
await mustFail("Payment signed before the unlink", forUnlinked, newWallet, REFUSED.notLinked);

console.log("\nCheck it yourself");
const width = Math.max(...links.map(([what]) => what.length));
for (const [what, hash] of links) console.log(`  ${what.padEnd(width)}  ${EXPLORER}/tx/${hash}`);

if (wrong > 0) fail(`${wrong} of the checks above went wrong.`);
console.log("\nEvery check passed.");
