// A payment that waits for days, and a phone number that moves in the meantime. On Stellar's
// test network, with new keys and free test money.
//
//   node approve.mjs
//
// A company's account needs two signatures for every payment. Ana signs on Monday, and Ben on
// Wednesday. On Tuesday the supplier they want to pay moves the number to a new wallet.
//
// What to notice: Ben's program warns him, and he signs all the same. The payment still does not
// reach the old wallet, because Stellar looks the number up again at the moment when the money
// would move. An ordinary payment that was signed on the same Monday does reach it.
//
// What this program says about a payment is checked first. The first thing that is not so ends
// it with exit code 1.

import { Horizon, Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import {
  TESTNET,
  TESTNET_DEPLOYMENT,
  checkPerson,
  claimDemoNumber,
  contractErrorCode,
  explain,
  explorerUrl,
  formatGrouped,
  fundAccount,
  moveNumber,
  picturesInWords,
  readBalances,
  resolvePhone,
  submitSigned,
} from "@mergenpay/sdk";
import { checkPayment } from "./check.mjs";
import {
  needTwoSignatures,
  nextNumberOf,
  patiently,
  prepareOrdinaryPayment,
  preparePayment,
  server,
} from "./company.mjs";

const { rpcUrl, networkPassphrase } = TESTNET;
const horizon = new Horizon.Server(TESTNET.horizonUrl);
const xlm = TESTNET_DEPLOYMENT.assets.find((asset) => asset.code === "XLM");
/** What the pay contract answers when the number leads to another wallet than the payer said. */
const RECIPIENT_CHANGED = 122;

// `submitSigned` follows a payment for as long as a ledger could still take it. Here that is
// three days, so this program has an end of its own.
setTimeout(() => check(false, "the test network took longer than five minutes"), 300_000).unref();

console.log("The days are a story and pass at once. The transactions are real, with test money.\n");

console.log("Before it starts");
const [company, ana, ben, oldWallet, newWallet] = Array.from({ length: 5 }, () => Keypair.random());
// Ben only signs, so he needs no account of his own on Stellar.
const funded = await Promise.all([company, ana, oldWallet, newWallet].map(giveTestMoney));
check(!funded.includes(false), "there was no free test money");

const setUp = await needTwoSignatures(company, [ana, ben]);
say("The company's account pays only when Ana and Ben have both signed.");
link(setUp.hash);

const linked = await claimDemoNumber({ owner: oldWallet });
check(linked.ok, `the supplier got no number (${linked.error})`);
say(`The supplier has the number ${formatGrouped(linked.number)}.`);
say(`Three pictures stand for the person behind it: ${picturesInWords(linked.record.mark)}.`);
link(linked.hash);

// What Ana and Ben both have. There is a phone number on the invoice, and no address.
const invoice = { number: linked.number, amount: "40", note: "Invoice 014" };

console.log("\nMonday");
const monday = await find(invoice.number);
const payment = await preparePayment(wanted(monday));
check((await look(payment.toXDR())).ok, "the payment is not the one on the invoice");
const days = (Number(payment.timeBounds.maxTime) - Date.now() / 1000) / 86_400;
check(days > 2.99, `the payment is good for ${days.toFixed(2)} days, and not for three`);
payment.sign(ana);
say(`Ana prepares ${invoice.amount} XLM for the number, good for three days, and signs.`);

const answer = await answerTo(payment);
check(answer === "opBadAuth", `with one signature, Stellar's answer was ${answer}`);
say("One signature is not enough: Stellar does not take the payment yet.");

const text = payment.toXDR();
say(`Ben gets it as text, as if by mail: ${text.slice(0, 20)}… (${text.length} characters).`);

const toAddress = { from: company.publicKey(), to: monday.destination, amount: "1" };
const ordinary = await prepareOrdinaryPayment(toAddress);
ordinary.sign(ana, ben);
say("To compare, both sign an ordinary payment of 1 XLM to the address behind the number.");

console.log("\nTuesday");
const { identifier } = monday.record;
const moved = await moveNumber({ identifier, from: oldWallet, to: newWallet });
check(moved.ok, `the number did not move (${moved.error})`);
say("The supplier changes wallets and takes the number along.");
link(moved.hash);
const before = await balancesAfter(moved.hash);

console.log("\nWednesday");
// A person who looks. It is the text and the check of Monday, and another answer.
const looked = await look(text);
check(!looked.ok && looked.problems.length === 1, "Ben's program did not see what has changed");
say("Ben's program reads the text, looks the number up, and says not to sign:");
say(`  "${looked.problems[0]}"`);

// A network that looks, whatever the person does.
say("He is in a hurry and signs all the same.");
const signed = TransactionBuilder.fromXDR(text, networkPassphrase);
signed.sign(ben);
const refused = await submitSigned(rpcUrl, signed).catch((err) => err);
check(refused.reason === "failed", `no ledger refused it: ${refused.message ?? "it was paid"}`);
// The ledger says that the call failed, and not why. The same payment, only tried, does.
const { error } = await server.simulateTransaction(signed);
check(contractErrorCode(error) === RECIPIENT_CHANGED, `it failed for another reason: ${error}`);
check(String(await balancesAfter(refused.hash)) === String(before), "a refused payment paid");
say("Stellar looks the number up as well, inside the payment, and refuses it:");
say(`  "${explain("recipient_changed").means}."`);
say("Nothing was paid.");
link(refused.hash);

const late = await submitSigned(rpcUrl, ordinary);
say("The ordinary payment looks nothing up. It is in the old wallet, which nobody opens any more.");
link(late.hash);

const wednesday = await find(invoice.number);
check(checkPerson(wednesday.record, monday.record) === "moved", "it is not the same person");
say("Ana looks the number up. The pictures are the same: the same person, with another wallet.");
const anew = await preparePayment(wanted(wednesday));
anew.sign(ana);
const fine = await look(anew.toXDR());
check(fine.ok, `Ben's program objects: ${fine.problems?.join(" ")}`);
fine.tx.sign(ben);
const paid = await submitSigned(rpcUrl, fine.tx);
say("She prepares the payment again and signs. Ben's program has no objection, and he signs too.");
link(paid.hash);

// To the seventh decimal. Ana's account sent the two payments to the number and paid their fees,
// and the company's own account sent the ordinary one.
const fee = Number((await inHistory(late.hash)).fee_charged);
const change = (await balancesAfter(paid.hash)).map((balance, i) => balance - before[i]);
check(String(change) === String([-41e7 - fee, 1e7, 40e7]), `the balances changed by ${change}`);
console.log("\nThe balances agree: the old wallet got 1 XLM, and the new one 40 XLM.");

// ---- What the story is made of.

/** The first thing that is not as it should be ends the program. */
function check(isSo, otherwise) {
  if (isSo) return;
  console.error(`\nStopped: ${otherwise}`);
  process.exit(1);
}

function say(sentence) {
  console.log(`  ${sentence}`);
}

function link(hash) {
  console.log(`    ${explorerUrl(TESTNET.explorerUrl, "tx", hash)}`);
}

function giveTestMoney(key) {
  return fundAccount({ ...TESTNET, address: key.publicKey() });
}

/** Which wallet a number leads to at this moment, and who is behind it. */
async function find(number) {
  const found = await resolvePhone(number);
  check(found.status === "found", `the number was not found (${found.status})`);
  return found;
}

/**
 * The payment on the invoice, to the wallet that the number leads to. Ana's side makes it from
 * this, and Ben's side compares the text with it. Each of them looks the number up again.
 */
function wanted({ record, destination }) {
  return {
    payContractId: TESTNET_DEPLOYMENT.pay,
    attester: record.attester,
    identifier: record.identifier,
    from: company.publicKey(),
    to: destination,
    assetId: xlm.contractId,
    amount: invoice.amount,
    note: invoice.note,
    // The number came to this wallet less than 7 days ago. Without this, Stellar refuses that.
    acceptNewOwner: true,
    sender: ana.publicKey(),
  };
}

/** What a person's program does before they sign. */
async function look(encoded) {
  const next = await nextNumberOf(ana.publicKey());
  return checkPayment(encoded, { ...wanted(await find(invoice.number)), next });
}

/** What Stellar says at once about a payment that somebody hands over. "PENDING": it takes it. */
function answerTo(tx) {
  return patiently(async () => {
    const { status, errorResult } = await server.sendTransaction(tx);
    if (status === "TRY_AGAIN_LATER") throw new Error("Stellar's server is busy.");
    return errorResult?.result.results?.[0].type ?? errorResult?.result.type ?? status;
  });
}

/** A transaction in the public history, which can be a moment behind. */
function inHistory(hash) {
  return patiently(() => horizon.transactions().transaction(hash).call());
}

/** What the company, the old and the new wallet have after a transaction, in 0.0000001 XLM. */
async function balancesAfter(hash) {
  await inHistory(hash);
  const read = (key) => readBalances({ horizon, account: key.publicKey(), assets: [] });
  const balances = await Promise.all([company, oldWallet, newWallet].map(read));
  return balances.map(({ XLM }) => Math.round(Number(XLM) * 1e7));
}
