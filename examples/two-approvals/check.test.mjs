// npm test. No network and no money: right and wrong payments, all of them built here.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  Account,
  Asset,
  Keypair,
  Networks,
  Operation,
  SorobanDataBuilder,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { TESTNET_DEPLOYMENT, buildPayOperation } from "@mergenpay/sdk";
import { checkPayment } from "./check.mjs";
import { withRoom } from "./company.mjs";

const { pay, directory, attester, assets } = TESTNET_DEPLOYMENT;
const contractOf = (code) => assets.find((asset) => asset.code === code).contractId;
const [company, ana, supplier, stranger] = Array.from({ length: 4 }, () => Keypair.random());

const DAY = 86_400;
const MONDAY = Date.parse("2026-12-21T09:00:00Z");
const WEDNESDAY = MONDAY + 2 * DAY * 1000;

const asked = {
  payContractId: pay,
  attester,
  identifier: "ab".repeat(32),
  from: company.publicKey(),
  to: supplier.publicKey(),
  assetId: contractOf("XLM"),
  amount: "40",
  note: "Invoice 014",
  acceptNewOwner: true,
  sender: ana.publicKey(),
  // Ana's account has sent 41 transactions so far.
  next: 42n,
};

/** The approval that a signature of the transaction covers. */
const bySignature = (func) =>
  new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        func.invokeContract,
      ),
      subInvocations: [],
    }),
  });

/** The call of the payment. What is given here differs from what was asked. */
const callWith = (other) =>
  buildPayOperation({ ...asked, ...other }).body.invokeHostFunctionOp.hostFunction;

/** A payment as Ana's side makes it on Monday, signed by her. */
function payment({
  func = callWith({}),
  auth = [bySignature(func)],
  source = asked.from,
  operations = [Operation.invokeHostFunction({ func, auth, source })],
  sender = asked.sender,
  after = "41",
  fee = "10000",
  minTime = 0,
  maxTime = MONDAY / 1000 + 3 * DAY,
  minSequence,
} = {}) {
  const builder = new TransactionBuilder(new Account(sender, after), {
    fee,
    networkPassphrase: Networks.TESTNET,
    timebounds: { minTime, maxTime },
  });
  for (const operation of operations) builder.addOperation(operation);
  if (minSequence) builder.setMinAccountSequence(minSequence);
  const tx = builder.build();
  tx.sign(ana);
  return tx;
}

const problemsOf = (tx, now = WEDNESDAY) => checkPayment(tx.toXDR(), asked, now).problems ?? [];

describe("the payment that came as text", () => {
  test("passes when it is the one on the invoice, and keeps the first signature", () => {
    const sent = payment();
    const looked = checkPayment(sent.toXDR(), asked, WEDNESDAY);
    assert.ok(looked.ok, looked.problems?.join(" "));
    assert.deepEqual(looked.tx.hash(), sent.hash());
    assert.equal(looked.tx.signatures.length, 1);
  });

  test("fails when the number leads to another wallet by now", () => {
    const newWallet = Keypair.random().publicKey();
    const { ok, problems } = checkPayment(
      payment().toXDR(),
      { ...asked, to: newWallet },
      WEDNESDAY,
    );
    assert.equal(ok, false);
    assert.deepEqual(problems, ["It pays another wallet than the one the number leads to now."]);
  });

  const others = {
    "another account that pays": [{ from: stranger.publicKey() }, /not the company/],
    "another number": [{ identifier: "cd".repeat(32) }, /another phone number/],
    "another one who vouches": [{ attester: stranger.publicKey() }, /somebody else's word/],
    "another currency": [{ assetId: contractOf("USDC") }, /another currency/],
    "another amount": [{ amount: "400" }, /amount/],
    "another recipient": [{ to: stranger.publicKey() }, /another wallet/],
    "another rule for new numbers": [{ acceptNewOwner: false }, /another rule/],
    "another note": [{ note: "Invoice 015" }, /note/],
    "no note": [{ note: undefined }, /note/],
    "an exchange rate": [{ worth: { dollars: "4", maxOffPercent: 1 } }, /exchange rate/],
  };
  for (const [what, [other, says]] of Object.entries(others)) {
    test(`fails with ${what}, and says only that`, () => {
      const problems = problemsOf(payment({ func: callWith(other) }));
      assert.equal(problems.length, 1);
      assert.match(problems[0], says);
    });
  }

  test("fails with a rule for the age of the link", () => {
    const func = callWith({});
    func.invokeContract.args[3] = xdr.ScVal.scvU64(60n);
    assert.deepEqual(problemsOf(payment({ func })), ["It asks for a link of a certain age."]);
  });

  test("fails when it is no payment through the pay contract", () => {
    const no = ["It is not a payment through Mergen's pay contract."];
    const ordinary = Operation.payment({
      destination: asked.to,
      asset: Asset.native(),
      amount: "40",
      source: asked.from,
    });
    assert.deepEqual(problemsOf(payment({ operations: [ordinary] })), no);
    assert.deepEqual(problemsOf(payment({ operations: [] })), no);
    assert.deepEqual(problemsOf(payment({ func: callWith({ payContractId: directory }) })), no);

    const other = callWith({});
    other.invokeContract.functionName = "link";
    assert.deepEqual(problemsOf(payment({ func: other })), no);
  });

  test("fails when there is more in it than the payment", () => {
    const no = ["It is not a payment through Mergen's pay contract."];
    const func = callWith({});
    const right = Operation.invokeHostFunction({
      func,
      auth: [bySignature(func)],
      source: asked.from,
    });
    assert.deepEqual(problemsOf(payment({ operations: [right] })), []);
    assert.deepEqual(problemsOf(payment({ operations: [right, right] })), no);

    const longer = callWith({});
    longer.invokeContract.args.push(xdr.ScVal.scvVoid());
    assert.deepEqual(problemsOf(payment({ func: longer })), no);
  });

  test("fails when it is not the next one of the account that sends it", () => {
    const no = ["It is not the next payment of the account that sends it."];
    // One that is kept back could be paid as well, after another one for the same invoice.
    assert.deepEqual(problemsOf(payment({ after: "42" })), no);
    // And when something else was sent in the meantime, this one can never be paid.
    assert.deepEqual(problemsOf(payment({ after: "40" })), no);
  });

  test("fails with another sender, or a fee that nobody would offer", () => {
    assert.match(problemsOf(payment({ sender: asked.from }))[0], /Another account sends it/);
    assert.match(problemsOf(payment({ fee: "1000001" }))[0], /fee/);
  });

  test("fails when the signatures of the company are not what approves it", () => {
    const no = ["The company's two signatures are not what approves it."];
    const func = callWith({});
    const auth = [bySignature(func)];
    const bySender = Operation.invokeHostFunction({ func, auth });
    assert.deepEqual(problemsOf(payment({ operations: [bySender] })), no);
    assert.deepEqual(problemsOf(payment({ source: stranger.publicKey() })), no);
    assert.deepEqual(problemsOf(payment({ auth: [] })), no);
    assert.deepEqual(problemsOf(payment({ auth: [...auth, ...auth] })), no);
    const another = callWith({ amount: "9999", to: stranger.publicKey() });
    assert.deepEqual(problemsOf(payment({ auth: [bySignature(another)] })), no);
  });

  test("passes when the company's own account sends it, if that was agreed", () => {
    const func = callWith({});
    const operation = Operation.invokeHostFunction({ func, auth: [bySignature(func)] });
    const sent = payment({ sender: asked.from, operations: [operation] });
    const looked = checkPayment(sent.toXDR(), { ...asked, sender: asked.from }, WEDNESDAY);
    assert.ok(looked.ok, looked.problems?.join(" "));
  });

  test("fails without an end, after its end, and when it is good for too long", () => {
    const monday = MONDAY / 1000;
    assert.deepEqual(problemsOf(payment({ maxTime: 0 })), ["It has no end."]);
    assert.deepEqual(problemsOf(payment(), MONDAY + 3 * DAY * 1000), ["Its time is over."]);
    const long = payment({ maxTime: monday + 4 * DAY });
    assert.deepEqual(problemsOf(long, MONDAY), ["It is good for more than three days."]);
    assert.deepEqual(problemsOf(payment({ maxTime: monday + 3 * DAY + 60 }), MONDAY), []);
  });

  test("fails with a condition besides its end", () => {
    const later = payment({ minTime: WEDNESDAY / 1000 + 60 });
    assert.deepEqual(problemsOf(later), ["It cannot be sent yet."]);
    const other = payment({ minSequence: "0" });
    assert.deepEqual(problemsOf(other), ["It has conditions besides its end."]);
  });

  test("fails when it is wrapped, or no transaction at all", () => {
    const bump = TransactionBuilder.buildFeeBumpTransaction(
      stranger,
      "20000",
      payment(),
      Networks.TESTNET,
    );
    assert.deepEqual(problemsOf(bump), ["It is wrapped in another transaction."]);
    const { problems } = checkPayment("Dear Ben, please sign", asked, WEDNESDAY);
    assert.deepEqual(problems, ["It is not a Stellar transaction."]);
  });

  test("says everything that is wrong, not only the first thing", () => {
    const func = callWith({ amount: "400", to: stranger.publicKey() });
    assert.equal(problemsOf(payment({ func, maxTime: 0 })).length, 3);
  });
});

describe("a payment that waits", () => {
  test("may use more than Stellar worked out when it was prepared", () => {
    const onMonday = { instructions: 1_400_000, bytes: 376, stroops: 15_000n };
    const { instructions, bytes, stroops } = onMonday;
    const { resources, resourceFee } = withRoom(
      new SorobanDataBuilder()
        .setResources(instructions, bytes, bytes)
        .setResourceFee(stroops)
        .build(),
    );
    // Six more keys, at 44 bytes each, on the account of the company or of the supplier.
    assert.ok(resources.diskReadBytes >= bytes + 6 * 44);
    assert.ok(resources.writeBytes >= bytes + 6 * 44);
    // What a smart wallet costs more after four days: measured on the test network.
    assert.ok(resourceFee >= stroops + 14_000n);
    assert.equal(resources.instructions, instructions);
  });
});
