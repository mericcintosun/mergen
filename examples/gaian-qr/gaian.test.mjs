// node --test gaian.test.mjs. No key, no network: a fake fetch and transactions built here.

import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, test } from "node:test";
import {
  Account,
  Asset,
  Keypair,
  Memo,
  Networks,
  Operation,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import { TEST_USDC, checkDeposit, toStroops } from "./check.mjs";
import { GaianError, canonicalBody, gaianClient, readConfig, signRequest } from "./gaian.mjs";

// The placeholders of Gaian's docs. The expected signatures were made apart from this code,
// with the docs' own recipe: openssl dgst -sha256 -hmac … -binary | openssl base64 -A | tr '+/' '-_'
const apiKey = "gaian_pub_xxx";
const secret = "gaian_secret_xxx";
const QUOTE = {
  qrString: "...",
  amount: 250000,
  chainId: 8453,
  settlementCurrency: "USDC",
  userId: "user_01H8XGJWBWBAQ4ZP",
};

describe("signing a request", () => {
  test("the body has its top-level keys sorted, without spaces", () => {
    assert.equal(
      canonicalBody(QUOTE),
      '{"amount":250000,"chainId":8453,"qrString":"...","settlementCurrency":"USDC","userId":"user_01H8XGJWBWBAQ4ZP"}',
    );
    assert.equal(canonicalBody({ b: { z: 1, a: 2 }, a: [3] }), '{"a":[3],"b":{"z":1,"a":2}}');
    assert.equal(canonicalBody(undefined), "");
  });

  test("a POST with a body matches the docs' recipe, padding and all", () => {
    const signature = signRequest({
      apiKey,
      secret,
      method: "POST",
      path: "/api/v2/quote",
      body: canonicalBody(QUOTE),
      timestamp: "1766246403",
    });
    // Plain base64 was qCGXo81llFZpxRPgvQqgjQ/H1lnfEB/bAr0ge+viDtM=
    assert.equal(signature, "qCGXo81llFZpxRPgvQqgjQ_H1lnfEB_bAr0ge-viDtM=");
  });

  test("a GET signs its query and an empty body", () => {
    const signature = signRequest({
      apiKey,
      secret,
      method: "GET",
      path: "/api/v2/users/123",
      query: "status=success&page=2",
      timestamp: "1766246400",
    });
    assert.equal(signature, "8onnFY7XwIJ-zxzE7TmqAENotNvwaA1Up31aHYYFf_w=");
  });

  test("it keeps the '=' that Node's base64url drops", () => {
    const parts = { apiKey, secret, method: "GET", path: "/api/v2/users/1", timestamp: "1" };
    const signature = signRequest(parts);
    const nodeOwn = createHmac("sha256", secret)
      .update(`${apiKey}GET/api/v2/users/11`)
      .digest("base64url");
    assert.equal(signature.length, 44);
    assert.ok(signature.endsWith("="));
    assert.equal(signature, `${nodeOwn}=`);
  });
});

/** A fetch that remembers what it was asked and answers `reply`. */
function fakeFetch(reply = { status: 200, body: { success: true, data: { ok: 1 } } }) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, ...init });
    return new Response(JSON.stringify(reply.body), { status: reply.status });
  };
  return { calls, fetch };
}

describe("the client", () => {
  test("sends the signed bytes, the four headers and a new request id each time", async () => {
    const { calls, fetch } = fakeFetch();
    const gaian = gaianClient({ apiKey, secret, fetch, now: () => 1766246403_000 });
    assert.deepEqual(await gaian.quote(QUOTE), { ok: 1 });
    await gaian.quote(QUOTE);

    const [first, second] = calls;
    assert.equal(first.url, "https://sandbox.gaian.network/api/v2/quote");
    assert.equal(first.method, "POST");
    assert.equal(first.body, canonicalBody(QUOTE));
    assert.equal(first.headers["X-Gaian-Key"], apiKey);
    assert.equal(first.headers["X-Gaian-Timestamp"], "1766246403");
    assert.equal(
      first.headers["X-Gaian-Signature"],
      "qCGXo81llFZpxRPgvQqgjQ_H1lnfEB_bAr0ge-viDtM=",
    );
    assert.match(first.headers["X-Request-ID"], /^[0-9a-f-]{36}$/);
    assert.notEqual(first.headers["X-Request-ID"], second.headers["X-Request-ID"]);
    assert.ok(!JSON.stringify(calls).includes(secret), "the secret never leaves");
  });

  test("a GET has no body, and ids go into the path", async () => {
    const { calls, fetch } = fakeFetch();
    await gaianClient({ apiKey, secret, fetch }).order("ord_1");
    assert.equal(calls[0].url, "https://sandbox.gaian.network/api/v2/orders/ord_1");
    assert.equal(calls[0].body, undefined);
    const { headers } = calls[0];
    const path = "/api/v2/orders/ord_1";
    const timestamp = headers["X-Gaian-Timestamp"];
    const unsigned = { apiKey, secret, method: "GET", path, timestamp };
    assert.equal(headers["X-Gaian-Signature"], signRequest(unsigned));
  });

  test("a refusal becomes a GaianError with Gaian's own words", async () => {
    const answer = { message: "Signature verification failed" };
    const { fetch } = fakeFetch({ status: 401, body: answer });
    const gaian = gaianClient({ apiKey, secret, fetch });
    await assert.rejects(gaian.createUser(), (err) => {
      assert.ok(err instanceof GaianError);
      assert.equal(err.status, 401);
      assert.match(err.message, /401 to POST \/api\/v2\/users: Signature verification failed/);
      return true;
    });
  });
});

describe("the .env file", () => {
  const folderWith = async (text) => {
    const folder = await mkdtemp(join(tmpdir(), "gaian-qr-"));
    if (text !== null) await writeFile(join(folder, ".env"), text);
    return pathToFileURL(`${folder}/`);
  };

  test("without it, says what is missing", async () => {
    const config = await readConfig(await folderWith(null));
    assert.deepEqual(config.missing, [".env", "GAIAN_API_KEY", "GAIAN_API_SECRET"]);
  });

  test("an empty value counts as missing", async () => {
    const config = await readConfig(await folderWith("GAIAN_API_KEY=k\nGAIAN_API_SECRET=\n"));
    assert.deepEqual(config.missing, ["GAIAN_API_SECRET"]);
  });

  test("a key that was not pasted in one piece counts as missing", async () => {
    const text = 'GAIAN_API_KEY="one\ntwo"\nGAIAN_API_SECRET=ab…yz\n';
    const config = await readConfig(await folderWith(text));
    assert.deepEqual(config, { missing: ["GAIAN_API_KEY", "GAIAN_API_SECRET"] });
  });

  test("with both, reads both", async () => {
    const config = await readConfig(await folderWith("GAIAN_API_KEY=k\nGAIAN_API_SECRET=s\n"));
    assert.deepEqual(config, { apiKey: "k", secret: "s" });
  });
});

describe("the transaction Gaian hands over", () => {
  const payer = Keypair.random().publicKey();
  const depositAddress = Keypair.random().publicKey();
  const expiresAt = "2026-12-20T18:45:00.000Z";
  const deadline = Date.parse(expiresAt) / 1000;
  const order = { payer, depositAddress, amount: "4.710000", memo: "3f9a2c5b7d1e", expiresAt };
  const pay = (more = {}) =>
    Operation.payment({ destination: depositAddress, asset: TEST_USDC, amount: "4.71", ...more });

  function build({
    source = payer,
    operations = [pay()],
    memo = Memo.text(order.memo),
    maxTime = deadline,
    fee = "100",
    minSequence = null,
  } = {}) {
    const builder = new TransactionBuilder(new Account(source, "41"), {
      fee,
      networkPassphrase: Networks.TESTNET,
      memo,
      ...(maxTime === null ? {} : { timebounds: { minTime: 0, maxTime } }),
    });
    for (const operation of operations) builder.addOperation(operation);
    if (maxTime === null) builder.setTimeout(0);
    if (minSequence !== null) builder.setMinAccountSequence(minSequence);
    return builder.build();
  }
  const problemsOf = (tx) => checkDeposit(tx.toXDR(), order).problems ?? [];

  test("the payment of the order passes", () => {
    const result = checkDeposit(build().toXDR(), order);
    assert.ok(result.ok, result.problems?.join("; "));
    assert.equal(result.tx.source, payer);
  });

  test("another destination fails", () => {
    const other = Keypair.random().publicKey();
    assert.match(
      problemsOf(build({ operations: [pay({ destination: other })] }))[0],
      /not the deposit/,
    );
  });

  test("another asset fails: XLM, or a USDC of another issuer", () => {
    const fake = new Asset("USDC", Keypair.random().publicKey());
    assert.match(problemsOf(build({ operations: [pay({ asset: Asset.native() })] }))[0], /XLM/);
    assert.match(problemsOf(build({ operations: [pay({ asset: fake })] }))[0], /not in USDC of G/);
  });

  test("another amount fails", () => {
    assert.match(problemsOf(build({ operations: [pay({ amount: "4.7100001" })] }))[0], /4.7100001/);
    assert.match(
      problemsOf(build({ operations: [pay({ amount: "47.1" })] }))[0],
      /not the 4.710000/,
    );
  });

  test("an extra operation fails", () => {
    const more = Operation.payment({
      destination: Keypair.random().publicKey(),
      asset: Asset.native(),
      amount: "1",
    });
    assert.match(problemsOf(build({ operations: [pay(), more] }))[0], /2 operations/);
  });

  test("a removed or changed memo fails", () => {
    assert.match(problemsOf(build({ memo: Memo.none() }))[0], /no memo/);
    assert.match(problemsOf(build({ memo: Memo.text("3f9a2c5b7d1f") }))[0], /not "3f9a2c5b7d1e"/);
    assert.match(problemsOf(build({ memo: Memo.id("42") }))[0], /no memo/);
  });

  test("a time bound after the order's end, or none, fails", () => {
    assert.match(problemsOf(build({ maxTime: deadline + 1 }))[0], /after the order expires/);
    assert.match(problemsOf(build({ maxTime: null }))[0], /no end/);
  });

  test("a condition besides the time fails: one could use up the account's numbers", () => {
    const problems = problemsOf(build({ minSequence: "0" }));
    assert.deepEqual(problems, ["it has conditions other than its time to land"]);
  });

  test("an end that no calendar has fails with a sentence", () => {
    assert.match(problemsOf(build({ maxTime: 10 ** 15 }))[0], /it can land until forever/);
  });

  test("an order that ends within a second ends with that second", () => {
    const halfPast = { ...order, expiresAt: "2026-12-20T18:45:00.500Z" };
    assert.ok(checkDeposit(build({ maxTime: deadline + 1 }).toXDR(), halfPast).ok);
    assert.equal(checkDeposit(build({ maxTime: deadline + 2 }).toXDR(), halfPast).ok, false);
    assert.ok(checkDeposit(build({ maxTime: deadline - 60 }).toXDR(), order).ok);
  });

  test("another payer, or an operation of another account, fails", () => {
    const stranger = Keypair.random().publicKey();
    assert.match(problemsOf(build({ source: stranger }))[0], /not from the payer/);
    assert.match(problemsOf(build({ operations: [pay({ source: stranger })] }))[0], /made by/);
  });

  test("a large fee, a fee bump or something unreadable fails", () => {
    assert.match(problemsOf(build({ fee: "1000001" }))[0], /fee/);
    const bump = TransactionBuilder.buildFeeBumpTransaction(
      Keypair.random(),
      "200",
      build(),
      Networks.TESTNET,
    );
    assert.match(checkDeposit(bump.toXDR(), order).problems[0], /fee bump/);
    assert.match(checkDeposit("not a transaction", order).problems[0], /not a Stellar/);
  });

  test("amounts compare by value, to the stroop", () => {
    assert.equal(toStroops("4.71"), 47_100_000n);
    assert.equal(toStroops("4.7100000"), toStroops("4.710000"));
    assert.equal(toStroops("4.71000001"), null);
    assert.equal(toStroops("-1"), null);
  });
});
