// What Ben's program looks at before he signs. The payment came as text, by mail or some other
// way, and text can be changed or be too old. So it is compared with the invoice, with where the
// number leads right now, and with what the account that sends it has sent so far.
//
// Not looked at: whose signatures are in it, and how much of the network it may use. Where one of
// these is wrong, Stellar refuses the payment, and no money moves.
//
// This is a person's look, and a person can skip it. approve.mjs shows what happens then.

import { FeeBumpTransaction, Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import { buildPayOperation } from "@mergenpay/sdk";

/** The most that the payment may offer the network as its fee: 0.1 XLM. It costs about 0.001. */
const MAX_FEE_STROOPS = 1_000_000n;

/** A payment may wait for three days, and ten minutes more for clocks that do not agree. */
const LONGEST_WAIT_SECONDS = 3 * 86_400 + 600;

/** What it means when an argument of the call is not as it should be, in the contract's order. */
const ARGUMENTS = [
  "It is not the company that pays.", // from
  "It is for another phone number.", // identifier
  "It takes somebody else's word for who has the number.", // attesters
  "It asks for a link of a certain age.", // max_age
  "It pays in another currency.", // token
  "The amount is not the one on the invoice.", // amount
  "It pays another wallet than the one the number leads to now.", // to
  "It has another rule for a number that is new in its wallet.", // accept_new
  "The note is not the one on the invoice.", // note
  "It depends on an exchange rate.", // worth
];

const same = (a, b) => a?.toXdr("base64") === b.toXdr("base64");

/**
 * Whether `text` is the payment that `asked` describes, and can be paid now. `asked` is what goes
 * into `prepareCheckedPayment` too. `sender` is the account that sends the payment and pays its
 * fee, and `next` is the number that this account's next transaction has to have. Returns the
 * transaction to sign, or in plain words what is wrong with it.
 */
export function checkPayment(text, { sender, next, ...asked }, now = Date.now()) {
  const no = (...problems) => ({ ok: false, problems });

  let tx;
  try {
    // Read for the test network, so a signature on it counts there and nowhere else.
    tx = TransactionBuilder.fromXDR(text, Networks.TESTNET);
  } catch {
    return no("It is not a Stellar transaction.");
  }
  if (tx instanceof FeeBumpTransaction) return no("It is wrapped in another transaction.");

  // The call as this side would make it, to compare with the one that came.
  const wanted = buildPayOperation(asked).body.invokeHostFunctionOp.hostFunction.invokeContract;
  const [op] = tx.operations;
  const call = tx.operations.length === 1 ? op.func?.invokeContract : null;
  if (
    !call ||
    !same(call.contractAddress, wanted.contractAddress) ||
    call.functionName.toString() !== wanted.functionName.toString() ||
    call.args.length !== wanted.args.length
  ) {
    return no("It is not a payment through Mergen's pay contract.");
  }

  const problems = ARGUMENTS.filter((_, i) => !same(call.args[i], wanted.args[i]));
  if (tx.source !== sender) problems.push("Another account sends it than the one we agreed on.");
  // Stellar takes the transactions of an account one after the other, by their numbers. If Ben
  // signed one with a later number, somebody could keep it, have him sign another one for the
  // same invoice, and send both. One with a number that is used up can never be paid.
  if (BigInt(tx.sequence) !== BigInt(next)) {
    problems.push("It is not the next payment of the account that sends it.");
  }
  if (BigInt(tx.fee) > MAX_FEE_STROOPS) problems.push("Its fee is far too high.");

  // The signatures count as the company's word for this call when the company is its source.
  const [approval, ...more] = op.auth ?? [];
  if (
    (op.source ?? tx.source) !== asked.from ||
    approval?.credentials.type !== "sorobanCredentialsSourceAccount" ||
    !same(approval.rootInvocation.function.contractFn, call) ||
    more.length > 0
  ) {
    problems.push("The company's two signatures are not what approves it.");
  }

  const end = Number(tx.timeBounds?.maxTime ?? 0);
  const seconds = end - now / 1000;
  if (end === 0) problems.push("It has no end.");
  else if (seconds <= 0) problems.push("Its time is over.");
  else if (seconds > LONGEST_WAIT_SECONDS) problems.push("It is good for more than three days.");
  if (Number(tx.timeBounds?.minTime ?? 0) * 1000 > now) problems.push("It cannot be sent yet.");
  if (tx.toEnvelope().v1?.tx.cond.type === "precondV2") {
    problems.push("It has conditions besides its end.");
  }

  return problems.length > 0 ? no(...problems) : { ok: true, tx };
}
