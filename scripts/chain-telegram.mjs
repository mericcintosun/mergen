#!/usr/bin/env node
// Shows, on Stellar TESTNET, how a real phone number is linked without anybody's word for it:
//
//   1. Somebody logs in with Telegram, which signs what number they have. Their own device
//      makes a proof about that, and a contract that nobody has a key to checks both. The
//      number itself is not on the ledger.
//   2. Somebody else who knows the number finds the wallet behind it, and pays.
//   3. What proved the link can be read by everybody, and is worth nothing to them: Stellar
//      refuses it for another wallet, for another number, with another signature and for a link
//      that would last longer than it may.
//   4. The person unlinks the number. Nobody else takes part.
//
// "Refuses" means that Stellar put the transaction in a ledger, that the call in it failed
// there, and that the contract gave the reason that is expected.
//
// Telegram is a pretend one here, because nobody has a Telegram account with a made-up number:
// packages/telegram-proof/src/pretend-telegram.ts signs with a key that is public on purpose.
// All else is what the app does, with the same SDK, circuit and contracts. It works on the
// sandbox, whose contract knows the key of that pretend Telegram, and whose lookups use a
// published key. So nothing has to run beside it. It uses throwaway keys and test money, holds
// no secret of the project, and prints a link for every transaction.
//
// Run: pnpm chain:telegram               (after `pnpm build:packages`; it takes about a minute)

import { randomBytes, randomInt } from "node:crypto";
import { builtPackage, readDeployment } from "./lib/contracts.mjs";
import { INCLUSION_FEE, XLM, args, ledgerOf } from "./lib/ledger.mjs";
import { EXPLORER, TESTNET, fund } from "./lib/settings.mjs";
import { stellar } from "./lib/stellar.mjs";

const {
  Address,
  Keypair,
  SorobanDataBuilder,
  TransactionBuilder,
  humanizeEvents,
  scValToNative,
  xdr,
} = stellar;

const DAY = 86_400;
const AMOUNT = 1;
const NOTE = "Lunch, thanks";
/** What one transaction may take on the network, in instructions (December 2026). */
const MOST_INSTRUCTIONS = 400_000_000;

function fail(message) {
  console.error(`\nStopped: ${message}`);
  process.exit(1);
}

const core = await builtPackage("core").catch((err) => fail(err.message));
const sdk = await builtPackage("sdk").catch((err) => fail(err.message));
const { pretendLogin } = await import("../packages/telegram-proof/src/pretend-telegram.ts");
const { proveInNode } = await import("../packages/telegram-proof/src/node.ts");

const sandbox = await readDeployment("sandbox");
if (!sandbox?.telegram) {
  fail(
    "the sandbox has no contract for real numbers: `pnpm chain:deploy sandbox --only telegram`.",
  );
}
const { contractId: attester } = sandbox.telegram;
const [xlm] = sandbox.assets;
const ledger = ledgerOf(TESTNET);

/**
 * Where a blind lookup goes. There is nobody at this address. The sandbox's lookups use a
 * published key, so this script answers them itself. The public demo has a service for them,
 * which sees a hidden point and not the number.
 */
const LOOKUPS = "https://lookups.invalid";
async function answeringLookups(url, init) {
  if (url !== `${LOOKUPS}/v1/evaluate`) return fetch(url, init);
  const { blinded } = JSON.parse(init.body);
  const evaluated = core.evaluate(core.hexToBytes(blinded), core.TEST_KEY.secretKey);
  return Response.json({ evaluated: core.bytesToHex(evaluated) });
}

/** The sandbox as the SDK wants it. */
const places = {
  deployment: {
    ...sandbox,
    networkPassphrase: TESTNET.passphrase,
    explorerUrl: EXPLORER,
    // Nobody is here either: a number service takes no part in a real number.
    attesterUrl: "https://number-service.invalid",
    pepperUrl: LOOKUPS,
    telegram: { ...sandbox.telegram, insteadOf: sandbox.attester },
    lookupKey: core.TEST_LOOKUP_KEY,
  },
  fetch: answeringLookups,
};
const lookUp = (number) => sdk.resolvePhone(number, places);

/** The numbers +1 212 555 0100 to 0199 are for fiction. `n` counts through them. */
const madeUp = (n) => `+12125550${100 + (n % 100)}`;

/** One of them that nobody has linked in the sandbox now. */
async function freeNumber() {
  const first = randomInt(100);
  for (let n = first; n < first + 100; n++) {
    const { status } = await lookUp(madeUp(n));
    if (status === "none" || status === "expired") return madeUp(n);
    if (status === "unavailable") fail("Stellar's test network did not answer.");
  }
  return fail("all hundred made-up numbers are linked in the sandbox.");
}

// ---- What is checked after every step.
const links = [];
const note = (what, hash) => links.push([what, hash]);
let wrong = 0;
function check(ok, what) {
  console.log(`  ${ok ? "ok     " : "WRONG  "} ${what}`);
  if (!ok) wrong += 1;
  return ok;
}

/** Asks for up to ten seconds until the answer is yes: a public server can be a ledger behind. */
async function soon(question) {
  for (let i = 0; i < 20; i++) {
    if (await question()) return true;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return false;
}

// ---- The people.
console.log("Making three wallets with test money: a person, a payer and a thief…");
const [person, payer, thief] = [Keypair.random(), Keypair.random(), Keypair.random()];
await Promise.all([person, payer, thief].map((who) => fund(who.publicKey()))).catch((err) =>
  fail(err.message),
);
const number = await freeNumber();

// ---- 1. Log in with Telegram, prove it, link.
console.log(`\nThe owner of ${core.formatGrouped(number)} logs in with Telegram…`);
// The app chooses a word for the login (`nonce`), and Telegram signs it together with the
// number. The word stands for this one wallet, on this network and at this contract.
const login = sdk.startNumberProof({ ...places, owner: person.publicKey() });
const idToken = await pretendLogin({ number, nonce: login.nonce });

console.log("This machine makes the proof, and the wallet sends the link…");
let seconds = 0;
async function makeProof(request) {
  const began = performance.now();
  const proof = await proveInNode(request);
  seconds = (performance.now() - began) / 1000;
  return proof;
}
const { salt } = login;
const link = await sdk.claimProvenNumber({ ...places, owner: person, salt, idToken, makeProof });
if (!link.ok) fail(`the link did not go through (${link.error}).`);
const { record } = link;
note("Link", link.hash);

/** The link as everybody can read it. */
const { envelopeXdr, resultXdr } = await ledger.server.pollTransaction(link.hash);
const { sorobanData } = envelopeXdr.v1.tx.ext;
const written = Buffer.from(envelopeXdr.toXdr());
// What the transaction asked for before it was sent. The network counts what it really takes,
// which is less: contracts/README.md has both for one link.
const { instructions } = sorobanData.resources;
console.log(
  `  The proof took ${seconds.toFixed(1)} seconds. Stellar checked it for ` +
    `${XLM(resultXdr.feeCharged).toFixed(3)} test XLM. The transaction had set ` +
    `${Math.round(instructions / 1e6)} million instructions aside\n  ` +
    `(${Math.round((100 * instructions) / MOST_INSTRUCTIONS)}% of what a transaction may take). ` +
    `It has ${(written.length / 1024).toFixed(1)} KB.`,
);
check(record.attester === attester, "a contract vouches for it, and nobody has a key to that");
const days = (Date.parse(record.expiresAt) - Date.parse(record.claimedAt)) / 1000 / DAY;
check(Math.round(days) === 30, "it lasts 30 days, then the person logs in again");
const digits = number.slice(1);
const asNumber = Buffer.from(BigInt(digits).toString(16).padStart(14, "0"), "hex");
const [, answer] = idToken.split(".");
check(
  [digits, asNumber, answer].every((secret) => !written.includes(secret)),
  "neither the number nor what Telegram said is in the transaction",
);

// ---- 2. Somebody else has nothing but the number.
console.log("\nSomebody else types the number and pays…");
const found = await lookUp(number);
check(found.destination === person.publicKey(), "it leads to that wallet");
const balance = () =>
  ledger.read(xlm.contractId, "balance", [args.address(person.publicKey())]).then(XLM);
const before = await balance();
const payment = await sdk.payPhoneNumber({
  ...places,
  number,
  amount: String(AMOUNT),
  asset: xlm.code,
  note: NOTE,
  from: payer.publicKey(),
  signTransaction: sdk.signWithKey(payer),
  // In the app the payer sees who it is, and that the wallet has the number since today.
  confirm: ({ record: { owner }, newWallet }) => owner === person.publicKey() && newWallet,
});
if (check(payment.status === "paid", `the payment ${payment.message ?? "went through"}`)) {
  note("Payment", payment.hash);
  // The payer pays the fee, so the wallet has exactly the amount more.
  const arrived = () => balance().then((now) => Math.round((now - before) * 1e7) === AMOUNT * 1e7);
  check(await soon(arrived), `${AMOUNT} ${xlm.code} arrived`);
}

// ---- 3. What everybody can read is worth nothing to them.
const WHY = {
  4: "it would last longer than 31 days",
  5: "Telegram did not sign this",
  6: "the proof is not about this wallet and this number",
};

/** Telegram's signature and the proof, out of the transaction. */
const { operations } = TransactionBuilder.fromXDR(envelopeXdr.toXdr("base64"), TESTNET.passphrase);
const approvals = operations[0].auth.map(({ credentials }) => credentials.address);
const evidence = scValToNative(approvals.find(Boolean).signature);

/**
 * The number of the error that the contract gave, as the ledger has written it down. A call can
 * also fail before the contract is asked, and that would show nothing.
 */
async function reasonFor(hash) {
  const { diagnosticEventsXdr = [] } = await ledger.server.pollTransaction(hash);
  const errors = humanizeEvents(diagnosticEventsXdr).filter(
    ({ contractId, topics }) => contractId === attester && topics[0] === "error",
  );
  return errors[0]?.topics[1].code ?? null;
}

/**
 * Sends a link with this evidence, which the contract has to refuse for the reason `code`. The
 * SDK would not send it: a simulation shows the refusal before anything is signed. So the
 * transaction is put together here, with what the good link was allowed to take.
 */
async function mustRefuse(what, code, { sender = person, changed = {}, shown = evidence }) {
  const now = Math.floor(Date.now() / 1000);
  const wanted = {
    contractId: sandbox.directory,
    attester,
    identifier: record.identifier,
    owner: sender.publicKey(),
    issuedAt: now,
    expiresAt: now + 30 * DAY,
    ...changed,
  };
  const contract = new Address(attester).toScAddress();
  const nonce = randomBytes(8).readBigInt64BE();
  const approval = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: contract,
        nonce,
        signatureExpirationLedger: (await ledger.server.getLatestLedger()).sequence + 60,
        signature: args.struct({
          digest: args.bytes(shown.digest),
          made_at: args.u64(shown.made_at),
          proof: args.bytes(shown.proof),
          signature: args.bytes(shown.signature),
        }),
      }),
    ),
    rootInvocation: sdk.registerInvocation(wanted),
  });
  const voucher = { ...wanted, authEntry: approval.toXdr("base64") };
  // All that is written before the contract is asked: that this approval is used up.
  const used = xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract,
      key: xdr.ScVal.scvLedgerKeyNonce(new xdr.ScNonceKey({ nonce })),
      durability: xdr.ContractDataDurability.temporary,
    }),
  );
  const account = await ledger.server.getAccount(sender.publicKey());
  const tx = new TransactionBuilder(account, {
    fee: INCLUSION_FEE,
    networkPassphrase: TESTNET.passphrase,
  })
    .addOperation(sdk.buildRegisterOperation(voucher, wanted))
    .setSorobanData(new SorobanDataBuilder(sorobanData).setReadWrite([used]).build())
    .setTimeout(120)
    .build();
  tx.sign(sender);

  const { hash, message } = await ledger.submit(tx).then(
    () => ({ message: "it was linked" }),
    (err) => err,
  );
  const reason = hash ? await reasonFor(hash) : null;
  check(reason === code, `${what}: ${reason ? `refused, ${WHY[reason] ?? reason}` : message}`);
  if (hash) note(`Refused ${what}`, hash);
}

console.log("\nEverybody can copy the signature and the proof from the ledger. Trying them again…");
await mustRefuse("for a thief's wallet", 6, { sender: thief });
const identifier = core.identifierForNumber(
  madeUp(Number(digits.slice(-2)) + 1),
  core.TEST_KEY.secretKey,
  core.TEST_KEY.keyVersion,
  "bls-test-key",
  2,
);
await mustRefuse("for another number", 6, { changed: { identifier } });
const signature = Uint8Array.from(evidence.signature);
signature[100] ^= 1;
await mustRefuse("with another signature", 5, { shown: { ...evidence, signature } });
const expiresAt = Math.floor(Date.now() / 1000) + 90 * DAY;
await mustRefuse("for 90 days", 4, { changed: { expiresAt } });
check((await lookUp(number)).destination === person.publicKey(), "the number is where it was");

// ---- 4. Unlink.
console.log("\nThe person unlinks the number. Nobody else signs…");
const unlink = await sdk.revokeNumber({
  ...places,
  owner: person,
  identifier: record.identifier,
  attester: record.attester,
});
if (!unlink.ok) fail(`the unlink did not go through (${unlink.error}).`);
note("Unlink", unlink.hash);
const gone = () => lookUp(number).then(({ status }) => status === "none");
check(await soon(gone), "the number leads to nobody");

console.log("\nCheck it yourself");
const width = Math.max(...links.map(([what]) => what.length));
for (const [what, hash] of links) console.log(`  ${what.padEnd(width)}  ${EXPLORER}/tx/${hash}`);

if (wrong > 0) fail(`${wrong} of the checks above went wrong.`);
console.log("\nEvery check passed.");
