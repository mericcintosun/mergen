// Paid by phone number, then spent at a shop's QR code.
//
//   node spend.mjs
//
// 1. Two new wallets on Stellar's test network. One of them gets a made-up phone number.
// 2. The other pays that number 10 test dollars, through Mergen's pay contract.
// 3. The paid wallet pays a PIX QR code from Brazil with them, through Gaian's sandbox. This
//    program reads the transaction that Gaian hands over before it signs it.
//
// Real: the Stellar transactions, on the test network with test money, and Gaian's quote, order
// and check of the payment on Stellar. Simulated by Gaian's sandbox: the reais that the owner
// of the QR code gets, and the KYC, which takes made-up details. The payment to Gaian is an
// ordinary Stellar payment to Gaian's address, without Mergen's pay contract.
// Step 3 has not run against Gaian's sandbox yet, only against a stand-in (README.md).
//
// Exit codes: 0 done, 1 failed, 2 not set up (no .env: see README.md).

import { Horizon } from "@stellar/stellar-sdk";
import {
  PaymentError,
  TESTNET,
  TESTNET_DEPLOYMENT,
  claimDemoNumber,
  createGuestKeys,
  explorerUrl,
  payPhoneNumber,
  signWithKey,
  submitPayment,
} from "@mergenpay/sdk";
import { TEST_USDC, checkDeposit, toStroops } from "./check.mjs";
import { GaianError, explainMissing, gaianClient, readConfig } from "./gaian.mjs";
import { ensureUser } from "./setup.mjs";

/** The sandbox QR code of Gaian's docs: PIX, 25.00 BRL to FULANO DE TAL in Sao Paulo. */
const QR =
  "00020126380014br.gov.bcb.pix0116test@example.com520400005303986540525.005802BR5913FULANO DE TAL6009SAO PAULO62070503***6304EC18";
/** The amount written in that QR code, in reais. */
const QR_AMOUNT = 25;
/** What the payer sends to the number: enough for the QR code and Gaian's fee. */
const SENT = "10";
/** Stellar in Gaian's list of chains. */
const STELLAR = 148;

const here = new URL("./", import.meta.url);
const txLink = (hash) => explorerUrl(TESTNET.explorerUrl, "tx", hash);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const config = await readConfig(here);
if (config.missing) {
  console.error(explainMissing(config.missing));
  process.exit(2);
}

/** The payment to Gaian once it has been sent, and whether Stellar has confirmed it. */
let sentToGaian = null;

/** Ends the run with a plain sentence. */
class Stop extends Error {}

/**
 * One look at an order that is paid already: null when Gaian gave no answer just now, so that a
 * short failure of its service does not end the run. A refusal is thrown.
 */
async function look(asked) {
  try {
    return await asked;
  } catch (err) {
    if (err instanceof GaianError && err.status < 500 && err.status !== 429) throw err;
    return null;
  }
}

async function main() {
  const gaian = gaianClient(config);
  // First, before any money moves: is the key good, and may the user pay in Brazil?
  const userId = await ensureUser(gaian, here);

  // 1. Two new test wallets. `owner` gets the number and spends; `payer` pays the number.
  const dollars = TESTNET_DEPLOYMENT.assets.find((asset) => asset.code === "USDC");
  if (dollars?.issuer !== TEST_USDC.issuer) {
    throw new Stop("Mergen's demo and Gaian's sandbox use different test dollars now.");
  }
  const made = await createGuestKeys({ ...TESTNET, dollars, ownerStartXlm: "10" });
  if (!made.dollars) {
    throw new Stop("The test network's market sold no test dollars just now. Try again soon.");
  }
  const { owner, payer } = made;
  console.log(`Two new test wallets: ${owner.publicKey()} and the payer ${payer.publicKey()}.`);

  // 2. A made-up number for the first wallet, from the public demo, and a payment to it.
  const linked = await claimDemoNumber({ owner });
  if (!linked.ok) throw new Stop(`The demo linked no number (${linked.error}). Nothing was paid.`);
  console.log(`The first wallet now has the made-up number ${linked.number}.`);

  const paid = await payPhoneNumber({
    number: linked.number,
    amount: SENT,
    note: "For the market",
    from: payer.publicKey(),
    signTransaction: signWithKey(payer),
    // The number is minutes old in that wallet, so the SDK asks: yes, if it is ours.
    confirm: ({ record }) => record.owner === owner.publicKey(),
  });
  if (paid.status === "not_paid") throw new Stop(`Nothing was paid: ${paid.message}`);
  if (paid.status === "unknown") {
    throw new Stop(`The payment to the number is not confirmed yet: ${paid.explorerUrl}`);
  }
  console.log(`The payer paid ${linked.number} ${SENT} test dollars: ${paid.explorerUrl}`);

  // 3. The paid wallet pays the QR code: a quote, an order, a check, a signature.
  const quote = await gaian.quote({
    qrString: QR,
    amount: QR_AMOUNT,
    chainId: STELLAR,
    settlementCurrency: "USDC",
    userId,
    fromAddress: owner.publicKey(),
  });
  const shop = quote.qrInfo?.beneficiaryName ?? "the owner of the QR code";
  console.log(
    `Gaian's quote: ${quote.fiatAmount} ${quote.fiatCurrency} to ${shop} costs ${quote.settlementAmount} test dollars, fees included.`,
  );

  const order = await gaian.placeOrder(quote.quoteId);
  console.log(`Gaian's order ${order.orderId} waits for the payment until ${order.expiresAt}.`);
  if (toStroops(order.settlementAmount) !== toStroops(quote.settlementAmount)) {
    const asked = `The order asks ${order.settlementAmount}, the quote said ${quote.settlementAmount}`;
    throw new Stop(`${asked}. It was not signed.`);
  }

  const checked = checkDeposit(order.encodedTransaction, {
    payer: owner.publicKey(),
    depositAddress: order.depositAddress,
    amount: order.settlementAmount,
    memo: order.memo,
    expiresAt: order.expiresAt,
  });
  if (!checked.ok) {
    const problems = checked.problems.join("; ");
    throw new Stop(`Gaian's transaction is not the payment of the order: ${problems}. Not signed.`);
  }
  console.log(
    `Read before signing: one payment of ${order.settlementAmount} test dollars to Gaian's address, with the order's memo, before the order expires.`,
  );

  const signed = checked.tx;
  signed.sign(owner);
  const hash = Buffer.from(signed.hash()).toString("hex");
  try {
    await submitPayment(new Horizon.Server(TESTNET.horizonUrl), signed);
  } catch (err) {
    const codes = err instanceof PaymentError ? err.codes : [];
    // A refusal names a tx_ or op_ code. Anything else, and the payment may still land.
    if (codes.some((code) => /^(tx|op)_/.test(code))) {
      throw new Stop(`Stellar refused the payment to Gaian (${codes.join(", ")}).`);
    }
    sentToGaian = { hash, sure: false };
    throw new Stop(`Stellar did not say whether it took the payment to Gaian (${err.message}).`);
  }
  sentToGaian = { hash, sure: true };
  console.log(`The number's wallet paid Gaian: ${txLink(hash)}`);

  // Gaian looks for the payment on Stellar. "Not found yet" means: ask again, same hash.
  let verified = null;
  for (let tries = 0; tries < 20 && !verified; tries++) {
    const answer = await look(gaian.verifyOrder(order.orderId, hash)).catch((err) => {
      // An answer that was lost may have been a yes: then this is 409, and the order says more.
      if (err.status === 409 && tries > 0) return { status: 1 };
      throw err;
    });
    if (answer?.status === 1) verified = answer;
    else if (answer?.status === 2) {
      const why = [answer.message, answer.reasonCode].filter(Boolean).join(", ");
      throw new Stop(`Gaian found the payment and refused it: ${why}.`);
    } else await sleep(3000);
  }
  if (!verified) throw new Stop("Gaian has not found the payment on Stellar after a minute.");
  console.log(`Gaian found the payment on Stellar and accepted it.`);

  const terminal = new Set([10, 20, 21, 22]);
  let status = null;
  for (const until = Date.now() + 120_000; Date.now() < until;) {
    const now = await look(gaian.order(order.orderId));
    if (now && now.statusLabel !== status?.statusLabel) {
      console.log(`Gaian's order: ${now.statusLabel}.`);
    }
    status = now ?? status;
    if (terminal.has(status?.status)) break;
    await sleep(3000);
  }
  if (!terminal.has(status?.status)) {
    const said = status?.statusLabel ?? "without an answer";
    throw new Stop(`Gaian's order ${order.orderId} is still ${said} after two minutes.`);
  }
  if (status.status !== 10) {
    throw new Stop(`Gaian's order ${order.orderId} ended ${status.statusLabel}.`);
  }
  console.log(
    `Done. The money that came by phone number paid ${quote.fiatAmount} ${quote.fiatCurrency} at a QR code. In the sandbox that payout is simulated.`,
  );
}

try {
  await main();
} catch (err) {
  console.error(err instanceof Stop ? err.message : `Stopped: ${err.message}`);
  if (!sentToGaian) console.error("Nothing was sent to Gaian.");
  else if (sentToGaian.sure)
    console.error(`The payment to Gaian is on Stellar: ${txLink(sentToGaian.hash)}`);
  else
    console.error(`Look the payment to Gaian up before you try again: ${txLink(sentToGaian.hash)}`);
  process.exitCode = 1;
}
