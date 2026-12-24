#!/usr/bin/env node
// Shows, on Stellar TESTNET, how the practice login of the public site works, and why a key that
// everybody knows does no harm there:
//
//   1. Somebody takes the practice login, with one of the made-up numbers +1 212 555 0100 to
//      0199. All that follows is the real thing: their own device makes a proof, a contract
//      checks the login and the proof, and the directory keeps the link for a day.
//   2. Whoever goes by the practice contract finds the number and pays it. Whoever does not,
//      such as the SDK as it comes, finds nobody behind it.
//   3. The contract for real numbers refuses that same login: Telegram has not signed it.
//   4. The practice contract believes the login for any number, so anybody can write such a
//      record. This script writes one, for a number that is none of the hundred. It is on the
//      ledger, and it counts for nobody. That is the rule that keeps real numbers safe
//      (`vouchingFor` in packages/sdk/src/deployment.ts).
//   5. The person unlinks both. Nobody else takes part.
//
// It works on the public demo: its contracts, and its lookup service, which sees hidden points
// and no numbers. It asks that service about ten times. It uses throwaway keys and test money,
// holds no secret of the project, and prints a link for every transaction, but no number.
//
// `pnpm chain:telegram` shows more of what Stellar refuses, and does so on the sandbox.
//
// Run: pnpm chain:practice               (after `pnpm build:packages`; it takes about a minute)

import { createHash, randomBytes, randomInt } from "node:crypto";
import { builtPackage, readRecord } from "./lib/contracts.mjs";
import { INCLUSION_FEE, XLM, args, ledgerOf } from "./lib/ledger.mjs";
import { EXPLORER, TESTNET, fund } from "./lib/settings.mjs";
import { stellar } from "./lib/stellar.mjs";

const {
  Address,
  Contract,
  Keypair,
  SorobanDataBuilder,
  TransactionBuilder,
  humanizeEvents,
  scValToNative,
  xdr,
} = stellar;

const DAY = 86_400;
const AMOUNT = 1;
/** The contract's own code for "Telegram did not sign this". */
const BAD_SIGNATURE = 5;

function fail(message) {
  console.error(`\nStopped: ${message}`);
  process.exit(1);
}

const core = await builtPackage("core").catch((err) => fail(err.message));
const sdk = await builtPackage("sdk").catch((err) => fail(err.message));
const { pretendLogin } = await import("../packages/telegram-proof/src/pretend-telegram.ts");
const { proveInNode } = await import("../packages/telegram-proof/src/node.ts");

/** The demo as the SDK has it for everybody, and as the public site uses it. */
const asItComes = { deployment: sdk.TESTNET_DEPLOYMENT };
const places = { deployment: { ...sdk.TESTNET_DEPLOYMENT, practice: sdk.TESTNET_PRACTICE } };
const { deployment } = places;
const { contractId: practice } = deployment.practice;
const { contractId: realNumbers } = deployment.telegram;
const [xlm] = deployment.assets;
const ledger = ledgerOf(TESTNET);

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
  for (let i = 0; i < 10; i++) {
    if (await question()) return true;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return false;
}

/** One of the hundred that nobody has linked now. */
async function freeNumber() {
  const { prefix, size } = core.PRACTICE_RANGE;
  const first = randomInt(size);
  for (let n = first; n < first + size; n++) {
    const number = prefix + String(n % size).padStart(2, "0");
    const { status } = await sdk.resolvePhone(number, places);
    if (status === "none" || status === "expired") return number;
    if (status === "unavailable" || status === "rate_limited") {
      fail(`the lookup said "${status}". Try again in a few minutes.`);
    }
  }
  return fail("all hundred practice numbers are linked right now.");
}

// ---- The people.
console.log("Making two wallets with test money: a person and a payer…");
const [person, payer] = [Keypair.random(), Keypair.random()];
await Promise.all([person, payer].map((who) => fund(who.publicKey()))).catch((err) =>
  fail(err.message),
);
const owner = person.publicKey();
const number = await freeNumber();

// ---- 1. The practice login, a proof, a link.
console.log("\nThe person takes the practice login, with one of the hundred made-up numbers…");
const login = sdk.startNumberProof({ ...places, owner, practice: true });
const idToken = await pretendLogin({ number, nonce: login.nonce });
console.log("This machine makes the proof, and the wallet sends the link…");
const link = await sdk.claimProvenNumber({
  ...places,
  owner: person,
  salt: login.salt,
  idToken,
  makeProof: proveInNode,
  practice: true,
});
if (!link.ok) fail(`the link did not go through (${link.error}).`);
note("Practice link", link.hash);
check(link.record.attester === practice, "the practice contract vouches for it");
const hours = (Date.parse(link.record.expiresAt) - Date.now()) / 3_600_000;
check(hours > 23 && hours <= 24, "it lasts a day, so that the next person can have the number");

// ---- 2. Somebody else has nothing but the number.
console.log("\nSomebody else types the number…");
const found = await sdk.resolvePhone(number, places);
check(found.destination === owner, "the app on the public site finds the wallet");
const unfound = await sdk.resolvePhone(number, asItComes);
check(unfound.status === "none", "whoever has not named the practice contract finds nobody");

const balance = () => ledger.read(xlm.contractId, "balance", [args.address(owner)]).then(XLM);
const before = await balance();
const payment = await sdk.payPhoneNumber({
  ...places,
  number,
  amount: String(AMOUNT),
  asset: xlm.code,
  from: payer.publicKey(),
  signTransaction: sdk.signWithKey(payer),
  // In the app the payer sees that it is a practice number, and that it is new.
  confirm: ({ record, newWallet }) =>
    record.owner === owner && record.attester === practice && newWallet,
});
if (check(payment.status === "paid", `the payment ${payment.message ?? "went through"}`)) {
  note("Payment", payment.hash);
  // The payer pays the fee, so the wallet has exactly the amount more.
  const arrived = () => balance().then((now) => Math.round((now - before) * 1e7) === AMOUNT * 1e7);
  check(await soon(arrived), `${AMOUNT} ${xlm.code} arrived`);
}

// ---- A link that the SDK would not make, put together by hand.
/** The approval of a contract that checks logins: it looks at `evidence`, and has no key. */
async function registerBy(attester, { identifier, evidence }) {
  const issuedAt = Math.floor(Date.now() / 1000);
  const wanted = {
    contractId: deployment.directory,
    attester,
    identifier,
    owner,
    issuedAt,
    expiresAt: issuedAt + DAY,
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
          digest: args.bytes(evidence.digest),
          made_at: args.u64(evidence.made_at),
          proof: args.bytes(evidence.proof),
          signature: args.bytes(evidence.signature),
        }),
      }),
    ),
    rootInvocation: sdk.registerInvocation(wanted),
  });
  const account = await ledger.server.getAccount(owner);
  const tx = new TransactionBuilder(account, {
    fee: INCLUSION_FEE,
    networkPassphrase: TESTNET.passphrase,
  })
    .addOperation(
      sdk.buildRegisterOperation({ ...wanted, authEntry: approval.toXdr("base64") }, wanted),
    )
    .setTimeout(120);
  // What is written before the contract is asked: that this approval is used up.
  const used = xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract,
      key: xdr.ScVal.scvLedgerKeyNonce(new xdr.ScNonceKey({ nonce })),
      durability: xdr.ContractDataDurability.temporary,
    }),
  );
  return { tx, used };
}

// ---- 3. The same login at the contract for real numbers.
console.log("\nThe same login and proof, shown to the contract that vouches for real numbers…");
const { envelopeXdr } = await ledger.server.pollTransaction(link.hash);
const { operations } = TransactionBuilder.fromXDR(envelopeXdr.toXdr("base64"), TESTNET.passphrase);
const approvals = operations[0].auth.map(({ credentials }) => credentials.address);
/** The login's signature and the proof, as everybody can read them in the link above. */
const shown = scValToNative(approvals.find(Boolean).signature);
{
  const { identifier } = link.record;
  const { tx, used } = await registerBy(realNumbers, { identifier, evidence: shown });
  // A simulation would show the refusal before anything is sent. It is to stand on the ledger,
  // so the transaction goes out with what the good link was allowed to take.
  const allowed = new SorobanDataBuilder(envelopeXdr.v1.tx.ext.sorobanData)
    .appendFootprint([new Contract(realNumbers).getFootprint()], [])
    .setReadWrite([used])
    .build();
  const ready = tx.setSorobanData(allowed).build();
  ready.sign(person);
  const { hash, message } = await ledger.submit(ready).then(
    () => ({ message: "it was linked" }),
    (err) => err,
  );
  let reason = null;
  if (hash) {
    note("Refused for a real number", hash);
    const { diagnosticEventsXdr = [] } = await ledger.server.pollTransaction(hash);
    const errors = humanizeEvents(diagnosticEventsXdr).filter(
      ({ contractId, topics }) => contractId === realNumbers && topics[0] === "error",
    );
    reason = errors[0]?.topics[1].code ?? null;
  }
  const verdict = reason === BAD_SIGNATURE ? "refused, Telegram did not sign this" : message;
  check(reason === BAD_SIGNATURE, `the contract for real numbers: ${verdict}`);
}

// ---- 4. A number that is none of the hundred.
console.log("\nThe same key signs that a number outside the hundred is theirs…");
const other = core.DEMO_RANGE.prefix + String(randomInt(core.DEMO_RANGE.size)).padStart(3, "0");
const again = sdk.startNumberProof({ ...places, owner, practice: true });
const claimed = await pretendLogin({ number: other, nonce: again.nonce });
const refused = await sdk.claimProvenNumber({
  ...places,
  owner: person,
  salt: again.salt,
  idToken: claimed,
  makeProof: () => fail("the SDK went on with a number that is none of the hundred."),
  practice: true,
});
check(refused.error === "not_proven", "the SDK does not link it");

/** The secret behind a number's identifier, from the blind lookup service. */
async function pepperOf(e164) {
  const { keyVersion, publicKey } = deployment.lookupKey;
  const { blinded, r } = core.blind(e164);
  const answer = await fetch(`${deployment.pepperUrl}/v1/evaluate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ keyVersion, blinded: core.bytesToHex(blinded) }),
  });
  if (!answer.ok) fail(`the lookup service answered ${answer.status}. Try again in a few minutes.`);
  const { evaluated } = await answer.json();
  const point = core.unblindAndVerify(core.hexToBytes(evaluated), r, blinded, publicKey);
  return { pepper: core.derivePepper(point, keyVersion), keyVersion };
}

console.log("Somebody who does not use the SDK can link it all the same. This is how…");
const [head, claims, signature] = claimed.split(".");
const signed = `${head}.${claims}`;
const { pepper, keyVersion } = await pepperOf(other);
const tie = await ledger.read(practice, "tie", [args.address(owner)]);
const evidence = {
  digest: createHash("sha256").update(signed).digest(),
  made_at: JSON.parse(Buffer.from(claims, "base64url")).iat,
  proof: await proveInNode({ signed, pepper, keyVersion, tie, salt: again.salt }),
  signature: Buffer.from(signature, "base64url"),
};
const identifier = core.deriveNumberIdentifier(other, pepper, keyVersion);
const { tx } = await registerBy(practice, { identifier, evidence });
const ready = await ledger.server.prepareTransaction(tx.build());
ready.sign(person);
note("A record that counts for nobody", (await ledger.submit(ready)).hash);
const written = await readRecord(ledger, deployment, identifier, practice);
check(written?.owner === owner, "the practice contract believed it, and the record is there");
for (const [who, there] of [
  ["the app on the public site", places],
  ["the SDK as it comes", asItComes],
]) {
  const { status, destination } = await sdk.resolvePhone(other, there);
  const looked = status !== "unavailable" && status !== "rate_limited";
  check(looked && destination !== owner, `${who} does not find it`);
}

// ---- 5. Unlink.
console.log("\nThe person unlinks both. Nobody else signs…");
for (const [what, id] of [
  ["Practice unlink", link.record.identifier],
  ["The other unlink", identifier],
]) {
  const unlink = await sdk.revokeNumber({
    ...places,
    owner: person,
    identifier: id,
    attester: practice,
  });
  if (!unlink.ok) fail(`an unlink did not go through (${unlink.error}).`);
  note(what, unlink.hash);
}
const gone = () => sdk.resolvePhone(number, places).then(({ status }) => status === "none");
check(await soon(gone), "the practice number leads to nobody");

console.log("\nCheck it yourself");
const width = Math.max(...links.map(([what]) => what.length));
for (const [what, hash] of links) console.log(`  ${what.padEnd(width)}  ${EXPLORER}/tx/${hash}`);

if (wrong > 0) fail(`${wrong} of the checks above went wrong.`);
console.log("\nEvery check passed.");
