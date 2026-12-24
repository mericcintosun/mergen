// The company's side: an account that needs two signatures, and a payment that can wait three
// days for the second one.

import { setTimeout as pause } from "node:timers/promises";
import {
  Asset,
  Operation,
  SorobanDataBuilder,
  TransactionBuilder,
  rpc,
} from "@stellar/stellar-sdk";
import { TESTNET, freshAccount, prepareCheckedPayment, submitSigned } from "@mergenpay/sdk";

const { rpcUrl, networkPassphrase } = TESTNET;
export const server = new rpc.Server(rpcUrl);

const THREE_DAYS = 3 * 86_400;

/**
 * What a transaction offers for its place in a ledger, in stroops: 0.001 XLM. Stellar takes the
 * going rate, usually 100, and no more. The offer is part of what is signed, so a payment that
 * waits needs one that is still good on a busy day.
 */
const OFFER = "10000";

/**
 * Room for what can change while a payment waits. How much it may read, write and spend is part
 * of what is signed, and Stellar works that out to the byte, for the moment at which the payment
 * is prepared. Without room, a payment can be refused although the number never moved:
 *
 * - An account takes up more bytes when it gets another key, 44 for each. A payment reads and
 *   writes the company's account and the supplier's.
 * - Money in a smart wallet is stored for 30 days at a time. A payment to one that has rested for
 *   a day or more renews that, and pays for the days since then: 0.0014 XLM after four days.
 *
 * The bytes cost 0.00002 XLM. What a payment does not need of the 0.0025 XLM, it does not pay.
 */
const ROOM = { bytes: 300, stroops: 25_000n };

/** Asks again for ten seconds: the servers behind one address can be a ledger apart. */
export async function patiently(ask) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await ask();
    } catch (err) {
      if (attempt === 10) throw err;
      await pause(1000);
    }
  }
}

/** An account, ready for its next transaction. */
const accountOf = (address) =>
  patiently(() => freshAccount(() => server.getAccount(address), networkPassphrase, address));

/** The number that the next transaction of an account has to have. */
export async function nextNumberOf(address) {
  return BigInt((await accountOf(address)).sequenceNumber()) + 1n;
}

/**
 * Makes an ordinary account need two signatures for everything, with Stellar's own means. Its
 * own key counts for nothing after that, so nobody can pay alone. A real company gives three
 * people a key and asks for two of them: with two of two, one lost key locks the account.
 */
export async function needTwoSignatures(company, [first, second]) {
  const signer = (key) => ({ ed25519PublicKey: key.publicKey(), weight: 1 });
  const all = { masterWeight: 0, lowThreshold: 2, medThreshold: 2, highThreshold: 2 };
  const tx = new TransactionBuilder(await accountOf(company.publicKey()), {
    fee: OFFER,
    networkPassphrase,
  })
    .addOperation(Operation.setOptions({ signer: signer(first) }))
    .addOperation(Operation.setOptions({ signer: signer(second), ...all }))
    .setTimeout(60)
    .build();
  tx.sign(company);
  return submitSigned(rpcUrl, tx);
}

/**
 * A payment through Mergen, ready to sign and good for three days.
 *
 * `prepareCheckedPayment` makes one that the company's own account sends. It has that account's
 * next number (its sequence number), so any other payment that the company makes in those three
 * days would spoil it. That is why the same call is sent by another account here, `sender`: it
 * gives a number of its own and pays the fee, and the company's account stays free. The money is
 * still the company's, and still needs both signatures.
 *
 * `prepareCheckedPayment` has an option `source` for another sender as well. It does not fit
 * here: with it Stellar wants a separate approval, and not two signatures on the transaction.
 */
export async function preparePayment({ sender, ...payment }) {
  const own = await prepareCheckedPayment({ rpcUrl, ...payment, validForSeconds: THREE_DAYS });
  const [{ func }] = own.operations;
  const tx = new TransactionBuilder(await accountOf(sender), {
    fee: OFFER,
    networkPassphrase,
    timebounds: own.timeBounds,
  })
    .addOperation(Operation.invokeHostFunction({ func, auth: [], source: payment.from }))
    .build();
  // Stellar tries it out, and fills in what it needs and what the signatures approve.
  const prepared = await patiently(() => server.prepareTransaction(tx));
  const sorobanData = withRoom(prepared.toEnvelope().v1.tx.ext.sorobanData);
  return TransactionBuilder.cloneFrom(prepared, { sorobanData }).build();
}

/** What Stellar worked out that a payment needs, and some room. */
export function withRoom(needed) {
  const { instructions, diskReadBytes, writeBytes } = needed.resources;
  return new SorobanDataBuilder(needed)
    .setResources(instructions, diskReadBytes + ROOM.bytes, writeBytes + ROOM.bytes)
    .setResourceFee(needed.resourceFee + ROOM.stroops)
    .build();
}

/** An ordinary payment in XLM, for comparison. It goes to an address, and is good for as long. */
export async function prepareOrdinaryPayment({ from, to, amount }) {
  return new TransactionBuilder(await accountOf(from), { fee: OFFER, networkPassphrase })
    .addOperation(Operation.payment({ destination: to, asset: Asset.native(), amount }))
    .setTimeout(THREE_DAYS)
    .build();
}
