// Reads the transaction that Gaian wants signed, before anything is signed. Gaian builds it,
// and the payer's key signs it, so the payer's side checks that it is the payment of the order
// and nothing else.

import { Asset, FeeBumpTransaction, Networks, TransactionBuilder } from "@stellar/stellar-sdk";

/** Circle's test dollar on Stellar's test network: Gaian's sandbox and Mergen's demo both use it. */
export const TEST_USDC = new Asset(
  "USDC",
  "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
);

/** The most that the transaction may offer the network as its fee: 0.1 XLM. */
const MAX_FEE_STROOPS = 1_000_000n;

/** "4.71" is 47100000 stroops. Null for anything but a plain amount with up to 7 decimals. */
export function toStroops(amount) {
  const match = /^(\d+)(?:\.(\d{1,7}))?$/.exec(String(amount));
  if (!match) return null;
  return BigInt(match[1]) * 10_000_000n + BigInt((match[2] ?? "").padEnd(7, "0"));
}

const nameOf = (asset) => (asset.isNative() ? "XLM" : `${asset.code} of ${asset.issuer}`);

function memoText(memo) {
  if (memo?.type !== "text") return null;
  const { value } = memo;
  return typeof value === "string" ? value : Buffer.from(value).toString("utf8");
}

/**
 * Whether `encoded` (base64 XDR, as Place Order returns it) is exactly one payment of `amount`
 * test dollars from `payer` to `depositAddress`, with the order's `memo`, that cannot land
 * after `expiresAt` and has no other condition. Read for the test network, so a signature counts there and nowhere else.
 * Returns the transaction to sign, or what is wrong with it.
 */
export function checkDeposit(encoded, { payer, depositAddress, amount, memo, expiresAt }) {
  let tx;
  try {
    tx = TransactionBuilder.fromXDR(encoded, Networks.TESTNET);
  } catch {
    return { ok: false, problems: ["it is not a Stellar transaction"] };
  }
  if (tx instanceof FeeBumpTransaction) {
    return { ok: false, problems: ["it is wrapped in a fee bump"] };
  }

  const problems = [];
  if (tx.source !== payer) problems.push(`it is sent from ${tx.source}, not from the payer`);
  if (BigInt(tx.fee) > MAX_FEE_STROOPS) problems.push(`it offers a fee of ${tx.fee} stroops`);
  if (tx.operations.length !== 1) {
    problems.push(`it has ${tx.operations.length} operations instead of one`);
  }
  // A time to land is the only condition it may have. A minimum sequence number, for one, lets a
  // payment use up every number that the account has left, and the account never sends again.
  if (tx.toEnvelope().v1?.tx.cond.type === "precondV2") {
    problems.push("it has conditions other than its time to land");
  }
  const [op] = tx.operations;
  if (op && op.type !== "payment") problems.push(`it is a ${op.type}, not a payment`);
  if (op?.type === "payment") {
    if (op.source && op.source !== payer) problems.push(`its payment is made by ${op.source}`);
    if (op.destination !== depositAddress) {
      problems.push(`it pays ${op.destination}, not the deposit address`);
    }
    if (!op.asset.equals(TEST_USDC)) {
      problems.push(`it pays in ${nameOf(op.asset)}, not in ${nameOf(TEST_USDC)}`);
    }
    const wanted = toStroops(amount);
    if (wanted === null || toStroops(op.amount) !== wanted) {
      problems.push(`it pays ${op.amount}, not the ${amount} of the order`);
    }
  }

  const text = memoText(tx.memo);
  if (!memo) problems.push("the order has no memo to compare");
  else if (text === null) problems.push("it has no memo, so Gaian could not match it");
  else if (text !== memo) problems.push(`its memo is "${text}", not "${memo}"`);

  // Stellar counts whole seconds, so the order's last second counts as its end.
  const deadline = Math.ceil(Date.parse(expiresAt) / 1000);
  const lastSecond = Number(tx.timeBounds?.maxTime ?? 0);
  if (!Number.isFinite(deadline)) problems.push("the order has no time when it expires");
  else if (lastSecond === 0) problems.push("it has no end, so it could land after the order");
  else if (lastSecond > deadline) {
    // A Date ends in the year 275760, and this number may be any.
    const until = lastSecond < 8.64e12 ? new Date(lastSecond * 1000).toISOString() : "forever";
    problems.push(`it can land until ${until}, after the order expires at ${expiresAt}`);
  }

  return problems.length > 0 ? { ok: false, problems } : { ok: true, tx };
}
