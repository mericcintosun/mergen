#!/usr/bin/env node
// Shows, on Stellar TESTNET, the two things Mergen promises about unlinking:
//
//   1. One unlink stops every reader at once: the contract, the SDK lookup and the wallet
//      address service all stop finding the number.
//   2. A payment that was signed BEFORE the unlink does not pay afterwards: Stellar runs
//      the check again inside the payment and the payment fails. The same kind of payment,
//      sent while the number is still linked, pays.
//
// It links, pays and unlinks the way the app does (through the number service, the SDK and the
// pay contract), uses a fictional demo number, throwaway keys and test money, holds no secret
// of the project, and prints a link for every transaction so anyone can check the result on a
// public explorer. The payments are in test dollars when testnet's market is selling some, and
// in XLM otherwise.
//
// Run: pnpm chain:proof                  (with `pnpm dev` running, records on Stellar)
//  or: MERGEN_ORIGIN=https://<site> pnpm chain:proof     (against a public deployment)

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { EXPLORER, FRIENDBOT_URL, HORIZON_URL } from "./lib/settings.mjs";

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

const root = fileURLToPath(new URL("..", import.meta.url));
const at = (...parts) => join(root, ...parts);

function fail(message) {
  console.error(`\nStopped: ${message}`);
  process.exit(1);
}

let deployment;
try {
  deployment = JSON.parse(await readFile(at("contracts/testnet.json"), "utf8"));
} catch {
  fail("contracts/testnet.json is missing. Run `node scripts/chain-deploy.mjs` first.");
}

const { Horizon, StrKey, rpc } = (await import("./lib/stellar.mjs")).stellar;
// The packages are used as built. `pnpm dev` builds them; a checkout that only runs this
// script against a deployment has to build them once.
const built = (name) =>
  import(pathToFileURL(at("packages", name, "dist/index.js")).href).catch(() =>
    fail(`packages/${name} is not built yet. Run \`pnpm build\` once, then try again.`),
  );
const core = await built("core");
const sdk = await built("sdk");

// The number service must keep its records in the directory contract this script reads.
// Records in it are stored per attester and every copy of this repository signs with an
// attester of its own (scripts/chain-setup.mjs), so the attester is the running service's.
const health = await fetch(`${ATTESTER_URL}/health`, { signal: AbortSignal.timeout(15_000) })
  .then((res) => res.json())
  .catch(() => null);
if (!health) {
  fail(`the number service at ${ATTESTER_URL} did not answer. Start \`pnpm dev\` first.`);
}
if (health.store !== "stellar" || health.contractId !== deployment.directory) {
  fail(
    "the number service does not keep its records in the directory contract of " +
      "contracts/testnet.json. Run `pnpm chain:setup`, then start `pnpm dev` again.",
  );
}
if (typeof health.attester !== "string" || !StrKey.isValidEd25519PublicKey(health.attester)) {
  fail("the number service did not say which attester it signs with.");
}
const directory = {
  rpcUrl: deployment.rpcUrl,
  contractId: deployment.directory,
  attester: health.attester,
};
const pay = { payContractId: deployment.pay, assets: deployment.assets };
const [xlm, usdc] = ["XLM", "USDC"].map((code) => pay.assets.find((a) => a.code === code));
const horizon = new Horizon.Server(HORIZON_URL);

/** The three readers. Each answers "found", "none" or "skipped". */
async function readers(number, identifier, owner) {
  const contract = await sdk.readDirectory(identifier, directory);

  let lookup = "skipped";
  let wallets = "skipped";
  try {
    const resolved = await sdk.resolvePhone(number, {
      attesterUrl: ATTESTER_URL,
      pepperUrl: PEPPER_URL,
      directory,
    });
    if (resolved.status !== "unavailable") {
      lookup = resolved.status === "found" && resolved.destination === owner ? "found" : "none";
    }
  } catch {
    lookup = "skipped";
  }
  try {
    const url = new URL("/address", BRIDGE_URL);
    url.searchParams.set("q", `${number}*${FEDERATION_DOMAIN}`);
    url.searchParams.set("type", "name");
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (res.status === 200) wallets = (await res.json()).account_id === owner ? "found" : "none";
    else if (res.status === 404) wallets = "none";
  } catch {
    wallets = "skipped";
  }
  return {
    "the contract on Stellar": contract.status === "found" ? "found" : contract.status,
    "the SDK lookup (number stays on this machine)": lookup,
    "the wallet address service": wallets,
  };
}

function show(title, answers) {
  console.log(`\n${title}`);
  for (const [reader, answer] of Object.entries(answers)) {
    console.log(`  ${answer.padEnd(8)} ${reader}`);
  }
}

console.log("Making a new owner and a new payer, with test money…");
const wallets = await sdk
  .createGuestKeys({ horizonUrl: HORIZON_URL, friendbotUrl: FRIENDBOT_URL, dollars: usdc })
  .catch((err) => fail(`${err.message}.`));
const { owner, payer } = wallets;
const asset = wallets.dollars ? usdc : xlm;

async function balanceOf(address) {
  const { balances } = await horizon.loadAccount(address);
  const line = balances.find((b) =>
    asset.issuer === null
      ? b.asset_type === "native"
      : b.asset_code === asset.code && b.asset_issuer === asset.issuer,
  );
  return line?.balance ?? "0";
}

console.log("Linking a demo number to the owner's wallet, in one approval…");
const link = await sdk.claimDemoNumber({ attesterUrl: ATTESTER_URL, owner, directory, pay });
if (!link.ok) fail(`the link did not go through (${link.error}).`);
const number = link.number;
const identifier = link.record.identifier;
console.log(`  ${core.formatGrouped(number)} is linked.`);

/** A payment to the number that Stellar checks against the directory when it runs. */
async function checkedPayment() {
  const payment = await sdk.prepareCheckedPayment({
    rpcUrl: deployment.rpcUrl,
    payContractId: deployment.pay,
    attester: directory.attester,
    identifier,
    from: payer.publicKey(),
    to: owner.publicKey(),
    assetId: asset.contractId,
    amount: AMOUNT,
    note: NOTE,
    // The number was linked a moment ago, so the payer has to accept a new owner.
    acceptNewOwner: true,
    validForSeconds: 600,
  });
  payment.sign(payer);
  return payment;
}
const hashOf = (tx) => Buffer.from(tx.hash()).toString("hex");

show(
  "Before the unlink, who finds the number?",
  await readers(number, identifier, owner.publicKey()),
);

console.log(`\nWhile the number is linked, the payer sends ${AMOUNT} ${asset.code} to it…`);
const start = await balanceOf(owner.publicKey());
const first = await checkedPayment();
await sdk.submitSigned(deployment.rpcUrl, first).catch((err) => {
  fail(`the payment to a linked number did not go through (${err?.reason ?? "error"}).`);
});
console.log(
  `  Paid. Owner's balance: ${start} -> ${await balanceOf(owner.publicKey())} ${asset.code}`,
);
const [arrived] = (
  await sdk.recentIncomingPayments({ horizon, account: owner.publicKey(), ...pay })
).slice(-1);
console.log(`  The note that came with it: ${arrived?.memo ?? "(none was found)"}`);

console.log(`\nThe payer signs a second payment of ${AMOUNT} ${asset.code} and keeps it unsent…`);
const held = await checkedPayment();

console.log("The owner unlinks. Nobody else signs…");
const unlink = await sdk.revokeDemoNumber({
  attesterUrl: ATTESTER_URL,
  owner,
  identifier,
  directory,
});
if (!unlink.ok) fail(`the unlink did not go through (${unlink.error}).`);
show(
  "After the unlink, who finds the number?",
  await readers(number, identifier, owner.publicKey()),
);

console.log("\nSending the payment that was signed before the unlink…");
// Measured after the unlink, whose fee the owner paid in XLM.
const before = await balanceOf(owner.publicKey());
const sent = await sdk.submitSigned(deployment.rpcUrl, held).then(
  () => "PAID",
  (err) => (err?.reason === "failed" ? "failed" : `not sent (${err?.reason ?? "error"})`),
);
// "Failed" must mean that Stellar put the payment in a ledger and the call failed there, not
// that the payment was turned away before any ledger. So ask the ledger itself.
const onLedger =
  sent === "failed"
    ? await new rpc.Server(deployment.rpcUrl)
        .getTransaction(hashOf(held))
        .then((tx) => tx.status)
        .catch(() => "UNKNOWN")
    : null;
const outcome =
  sent !== "failed"
    ? sent
    : onLedger === "FAILED"
      ? "failed on Stellar"
      : `not on the ledger as failed (${onLedger})`;
const after = await balanceOf(owner.publicKey());

console.log(`
Result
  The payment signed before the unlink: ${outcome}
  Owner's balance before: ${before} ${asset.code}, after: ${after} ${asset.code}

Check it yourself
  Link                  ${EXPLORER}/tx/${link.hash}
  Payment while linked  ${EXPLORER}/tx/${hashOf(first)}
  Unlink                ${EXPLORER}/tx/${unlink.hash}
  Payment after unlink  ${EXPLORER}/tx/${hashOf(held)}`);

if (outcome !== "failed on Stellar" || before !== after) {
  fail("the payment signed before the unlink did not fail as it must.");
}
