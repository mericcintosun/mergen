// Runs with `node --test`, without a key and without the network.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { access, copyFile, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readConfig } from "./config.mjs";
import { decide, whyNot } from "./decide.mjs";
import { authHeaders, canonicalString, fystackClient, signRequest } from "./fystack.mjs";
import { keyFor, nextStep, openJournal } from "./journal.mjs";
import { readPeople } from "./people.mjs";

// The rule of https://docs.fystack.io/authentication, worked out by hand with openssl and with
// Python's hmac module, which agree:
//   printf '%s' "$canonical" | openssl dgst -sha256 -hmac fystack-example-secret -hex
// then the hex text base64-encoded. The documentation gives no vector of its own.
const SECRET = "fystack-example-secret";
const POST = {
  method: "POST",
  path: "/api/v1/wallets",
  timestamp: "1667836889",
  body: '{"name":"Treasury wallet","wallet_type":"mpc"}',
};
const POST_SIGN =
  "YTlkMjgyNzdiMDZjN2JlZTcxMWRmNjdmZTY4ZWJmYWI3YWRiNmM1MTM4ZTM3M2FjNzA0OGMxNzZiMTAyMjY2Zg==";
const WALLET = "c2b71329-34c9-45aa-89d3-ddde8b15dec5";
const GET_SIGN =
  "ZmY3ZTVjNjRiMDFiNDFhNWJiYTgyZTU3OWI5MjZmZWVkNjJjZTJiZTM3ZTZhM2E4YjkwZTlkMmE5ZTE3MTM2Ng==";

test("the canonical string has the documented order", () => {
  assert.equal(
    canonicalString(POST),
    'method=POST&path=/api/v1/wallets&timestamp=1667836889&body={"name":"Treasury wallet","wallet_type":"mpc"}',
  );
});

test("ACCESS-SIGN is the base64 of the hex HMAC-SHA256", () => {
  assert.equal(signRequest(SECRET, POST), POST_SIGN);
  assert.equal(
    Buffer.from(POST_SIGN, "base64").toString(),
    "a9d28277b06c7bee711df67fe68ebfab7adb6c5138e373ac7048c176b102266f",
  );
});

test("a GET signs an empty body and the path without its query string", () => {
  const url = `https://api.enterprise-sandbox.fystack.io/api/v1/wallets/${WALLET}/deposit-address?asset_id=x&address_type=stellar`;
  const headers = authHeaders(
    { apiKey: "key", apiSecret: SECRET },
    { method: "GET", url, timestamp: 1667836889 },
  );
  assert.deepEqual(headers, {
    "ACCESS-API-KEY": "key",
    "ACCESS-TIMESTAMP": "1667836889",
    "ACCESS-SIGN": GET_SIGN,
  });
});

/** A stand-in for fetch that answers from a list and remembers what it was asked. */
function fakeFetch(answers) {
  const asked = [];
  const fetch = async (url, init) => {
    asked.push({ url: String(url), ...init });
    const [status, body] = answers.shift();
    return new Response(JSON.stringify(body), { status });
  };
  return { fetch, asked };
}

test("the body that is sent is the body that was signed", async () => {
  const { fetch, asked } = fakeFetch([[200, { success: true, data: { wallet_id: WALLET } }]]);
  const fystack = fystackClient({ apiKey: "key", apiSecret: SECRET, fetch });
  assert.deepEqual(await fystack.createWallet("Payouts"), { wallet_id: WALLET });
  const [{ url, method, body, headers }] = asked;
  assert.equal(url, "https://api.enterprise-sandbox.fystack.io/api/v1/wallets");
  assert.equal(body, '{"name":"Payouts","wallet_type":"mpc"}');
  const timestamp = headers["ACCESS-TIMESTAMP"];
  const path = "/api/v1/wallets";
  assert.equal(headers["ACCESS-SIGN"], signRequest(SECRET, { method, path, timestamp, body }));
});

test("a withdrawal is asked again with the same key after a 503, never with a new one", async () => {
  const withdrawal = { id: "w1", status: "PENDING_APPROVAL" };
  const { fetch, asked } = fakeFetch([
    [503, { success: false, message: "try later" }],
    [200, { success: true, data: { auto_approved: false, withdrawal } }],
  ]);
  const fystack = fystackClient({ apiKey: "key", apiSecret: SECRET, fetch, wait: async () => {} });
  const answer = await fystack.requestWithdrawal(
    WALLET,
    { assetId: "xlm", amount: "1", recipientAddress: "G..." },
    "same-key",
  );
  assert.deepEqual(answer, withdrawal);
  assert.equal(asked.length, 2);
  assert.deepEqual(
    asked.map((request) => request.headers["X-Idempotency-Key"]),
    ["same-key", "same-key"],
  );
});

test("an answer that breaks off is no answer, and a refusal after it settles nothing", async () => {
  const asked = [];
  const broken = () =>
    new Response(
      new ReadableStream({
        start: (stream) => stream.error(new TypeError("terminated")),
      }),
    );
  const refusal = () => new Response('{"success":false,"message":"no"}', { status: 400 });
  const answers = [broken, refusal, refusal];
  const fystack = fystackClient({
    apiKey: "key",
    apiSecret: SECRET,
    fetch: async (url, init) => {
      asked.push(init.headers["X-Idempotency-Key"]);
      return answers.shift()();
    },
    wait: async () => {},
  });
  const ask = () =>
    fystack.requestWithdrawal(WALLET, { assetId: "a", amount: "1", recipientAddress: "G" }, "k");
  await assert.rejects(ask(), { name: "FystackError", status: 400, maybeMade: true });
  await assert.rejects(ask(), { name: "FystackError", status: 400, maybeMade: false });
  assert.deepEqual(asked, ["k", "k", "k"]);
});

test("a refusal is final, and the key and the secret never reach a message", async () => {
  const { fetch, asked } = fakeFetch([
    [400, { success: false, message: `insufficient balance for key ${"key-1"} ${SECRET}` }],
  ]);
  const fystack = fystackClient({
    apiKey: "key-1",
    apiSecret: SECRET,
    fetch,
    wait: async () => {},
  });
  await assert.rejects(
    fystack.requestWithdrawal(WALLET, { assetId: "a", amount: "1", recipientAddress: "G" }, "k"),
    (err) => err.status === 400 && !err.message.includes("key-1") && !err.message.includes(SECRET),
  );
  assert.equal(asked.length, 1);
});

// Lookups in the shape resolvePhone gives them.
const ALICE = "GCJDXJQD6QJZWE2HU65BKW7GA45W35FZUQX27VZIH3AAJP63MD4H2DU6";
const OTHER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const CONTRACT = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const found = (destination, mark = 1234) => ({
  status: "found",
  path: "blind",
  e164: "+447700900100",
  destination,
  record: { mark, owner: destination },
});

test("the same person in the same wallet is paid", () => {
  assert.deepEqual(decide(found(ALICE), found(ALICE)), { pay: true, destination: ALICE });
});

test("a number whose wallet changed between the lookup and the payment is not paid", () => {
  assert.equal(decide(found(ALICE), found(OTHER)).pay, false);
  assert.match(decide(found(ALICE), found(OTHER)).reason, /moved to another wallet/);
});

test("a number that went to somebody else is not paid", () => {
  const decision = decide(found(ALICE), found(ALICE, 99));
  assert.equal(decision.pay, false);
  assert.match(decision.reason, /somebody else/);
});

test("a number that is off is not paid", () => {
  const off = { status: "none", path: "blind" };
  assert.equal(decide(off, off).pay, false);
  const turnedOffMeanwhile = decide(found(ALICE), off);
  assert.equal(turnedOffMeanwhile.pay, false);
  assert.match(turnedOffMeanwhile.reason, /turned it off/);
  assert.equal(decide(found(ALICE), { status: "expired", expiredAt: "" }).pay, false);
  assert.equal(decide(found(ALICE), { status: "unavailable" }).pay, false);
});

test("a no that says nothing about the person is trouble, an answer is not", () => {
  const off = { status: "none", path: "blind" };
  const down = { status: "unavailable" };
  assert.ok(!decide(off, off).trouble);
  assert.ok(!decide(found(ALICE), off).trouble);
  assert.ok(decide(down, down).trouble);
  assert.ok(decide(found(ALICE), { status: "rate_limited", retryAfter: 9 }).trouble);
  assert.ok(decide({ status: "invalid" }, { status: "invalid" }).trouble);
  assert.ok(decide(found(ALICE), found(OTHER)).trouble);
});

test("a smart wallet is not paid by a classic payment", () => {
  assert.equal(decide(found(CONTRACT), found(CONTRACT)).pay, false);
});

test("a payment that waits for approval is not to be approved once the number moved", () => {
  const asked = { destination: ALICE, mark: 1234 };
  assert.equal(whyNot(asked, found(ALICE)), null);
  assert.match(whyNot(asked, found(OTHER)), /moved to another wallet/);
  assert.match(whyNot(asked, found(ALICE, 99)), /somebody else/);
  assert.match(whyNot(asked, { status: "none", path: "blind" }), /turned it off/);
  // Mergen gave no answer just now: that says nothing about the number.
  assert.equal(whyNot(asked, { status: "unavailable" }), null);
  assert.equal(whyNot(asked, { status: "rate_limited", retryAfter: 30 }), null);
});

test("a line that was asked for is followed, never asked for twice", () => {
  assert.equal(nextStep(undefined), "ask");
  // A refused request: only the number of its tries is kept.
  assert.equal(nextStep({ tries: 1 }), "ask");
  assert.equal(nextStep({ withdrawal: "w1", status: "PENDING_APPROVAL" }), "follow");
  assert.equal(nextStep({ withdrawal: "w1", status: "EXECUTED" }), "follow");
  assert.equal(nextStep({ withdrawal: "w1", status: "SUCCESS" }), "done");
  // Asked, and no answer came: again with the same key while Fystack knows it, then a person.
  const asked = "2026-12-21T17:41:00.000Z";
  const hours = (count) => Date.parse(asked) + count * 3_600_000;
  assert.equal(nextStep({ asked, key: "k" }, hours(0)), "ask again");
  assert.equal(nextStep({ asked, key: "k" }, hours(22)), "ask again");
  assert.equal(nextStep({ asked, key: "k" }, hours(23)), "look");
  assert.equal(nextStep({ asked }, hours(0)), "look");
  // Nothing was paid. A person or a policy said no: that stands. A failure is tried anew.
  assert.equal(nextStep({ withdrawal: "w1", status: "CANCELLED" }), "done");
  assert.equal(nextStep({ withdrawal: "w1", status: "DENIED_BY_POLICY" }), "done");
  assert.equal(nextStep({ withdrawal: "w1", status: "FAILED" }), "ask");
});

test("a line has one key, and another try after a final answer has another", () => {
  const key = keyFor(WALLET, "2026-12-alice");
  assert.match(key, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(keyFor(WALLET, "2026-12-alice"), key);
  const others = [
    keyFor(WALLET, "2027-01-alice"),
    keyFor("another wallet", "2026-12-alice"),
    keyFor(WALLET, "2026-12-alice", 1),
    keyFor(WALLET, "2026-12-alice", 2),
  ];
  assert.equal(new Set([key, ...others]).size, 5);
});

test("the list is read as it is, and a line that is not clear stops the payout", () => {
  const head = "reference,name,number,amount";
  const alice = { reference: "a", name: "Alice", number: "+447700900100", amount: "1" };
  assert.deepEqual(readPeople(`${head}\na,Alice,+447700900100,1\n`), [alice]);
  // As a spreadsheet writes it: a mark at the start, and Windows' line ends.
  assert.deepEqual(readPeople(`\uFEFF${head}\r\na, Alice ,+447700900100,1\r\n\r\n`), [alice]);
  for (const [text, wrong] of [
    ["a,Alice,+447700900100,1", /first line has to be reference,name,number,amount/],
    [`${head}\na,Alice,+447700900100`, /line 2 has to be/],
    [`${head}\na,"Doe, Alice",+447700900100,1`, /line 2 has to be/],
    [`${head}\na,Alice,+447700900100,1 XLM`, /line 2 has "1 XLM"/],
    [`${head}\na,Alice,+447700900100,0`, /line 2 has "0"/],
    [`${head}\na,Alice,+447700900100,1\na,Bob,+447700900101,2`, /line 3 has the reference/],
  ]) {
    assert.throws(() => readPeople(text), wrong);
  }
});

test("the journal is there for the next run, and a broken one stops the payout", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "fystack-journal-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const url = pathToFileURL(`${folder}/`);
  const first = await openJournal(url);
  assert.equal(await first.get("2026-12-alice"), undefined);
  assert.equal(await first.get("constructor"), undefined);
  await first.set("2026-12-alice", { withdrawal: "w1", status: "PENDING_APPROVAL" });
  await first.set("2026-12-bob", { asked: "2026-12-21T17:41:00.000Z" });
  await first.remove("2026-12-bob");
  const next = await openJournal(url);
  assert.deepEqual(await next.get("2026-12-alice"), {
    withdrawal: "w1",
    status: "PENDING_APPROVAL",
  });
  assert.equal(await next.get("2026-12-bob"), undefined);
  // Two runs at the same time: each sees what the other wrote, and loses none of it.
  await first.set("2026-12-carol", { withdrawal: "w3", status: "SUCCESS" });
  await next.set("2026-12-dave", { withdrawal: "w4", status: "SUCCESS" });
  assert.deepEqual(
    (await first.all()).map(([reference]) => reference),
    ["2026-12-alice", "2026-12-carol", "2026-12-dave"],
  );
  await writeFile(join(folder, "payouts.json"), "{ half");
  await assert.rejects(openJournal(url), /payouts\.json cannot be read/);
});

const here = fileURLToPath(new URL(".", import.meta.url));

test("settings: an empty line in .env does not hide what setup wrote", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "fystack-config-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const url = pathToFileURL(`${folder}/`);
  assert.deepEqual((await readConfig(url)).missing, ["FYSTACK_API_KEY", "FYSTACK_API_SECRET"]);
  await writeFile(
    join(folder, ".env"),
    "FYSTACK_API_KEY=a\nFYSTACK_API_SECRET=b\nFYSTACK_WALLET_ID=\n",
  );
  await writeFile(join(folder, ".env.wallet"), `FYSTACK_WALLET_ID=${WALLET}\n`);
  const { values, missing } = await readConfig(url);
  assert.deepEqual(missing, []);
  assert.equal(values.FYSTACK_WALLET_ID, WALLET);
});

test("settings: what setup wrote for one wallet does not count for another", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "fystack-config-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const url = pathToFileURL(`${folder}/`);
  const keys = "FYSTACK_API_KEY=a\nFYSTACK_API_SECRET=b\n";
  await writeFile(
    join(folder, ".env.wallet"),
    `FYSTACK_WALLET_ID=${WALLET}\nFYSTACK_STELLAR_ADDRESS=${ALICE}\n`,
  );
  await writeFile(join(folder, ".env"), `${keys}FYSTACK_WALLET_ID=${WALLET}\n`);
  assert.equal((await readConfig(url)).values.FYSTACK_STELLAR_ADDRESS, ALICE);
  await writeFile(join(folder, ".env"), `${keys}FYSTACK_WALLET_ID=another\n`);
  assert.equal((await readConfig(url)).values.FYSTACK_STELLAR_ADDRESS, undefined);
});

test("settings: a key that was not pasted in one piece counts as missing", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "fystack-config-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const url = pathToFileURL(`${folder}/`);
  await writeFile(join(folder, ".env"), 'FYSTACK_API_KEY="one\ntwo"\nFYSTACK_API_SECRET=ab…yz\n');
  assert.deepEqual((await readConfig(url)).missing, ["FYSTACK_API_KEY", "FYSTACK_API_SECRET"]);
});

test("without .env both programs say what is missing and stop with 2", async (t) => {
  // A copy without .env and .env.wallet, whatever this folder holds.
  const folder = await mkdtemp(join(tmpdir(), "fystack-unset-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const files = ["config.mjs", "decide.mjs", "fystack.mjs", "journal.mjs", "payout.mjs"];
  for (const file of [...files, "people.mjs", "setup.mjs", "people.csv"]) {
    await copyFile(join(here, file), join(folder, file));
  }
  await access(join(here, "node_modules"));
  await symlink(join(here, "node_modules"), join(folder, "node_modules"), "dir");
  await writeFile(join(folder, "package.json"), '{ "type": "module" }\n');
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith("FYSTACK_")),
  );
  for (const program of ["payout.mjs", "setup.mjs"]) {
    const run = spawnSync(process.execPath, [program], { cwd: folder, env, encoding: "utf8" });
    assert.equal(run.status, 2, `${program}: ${run.stdout}${run.stderr}`);
    assert.match(run.stdout, /FYSTACK_API_KEY and FYSTACK_API_SECRET missing/);
    assert.match(run.stdout, /Nothing was sent/);
  }
  const first = spawnSync(process.execPath, ["payout.mjs"], { cwd: folder, env, encoding: "utf8" });
  assert.match(first.stdout.split("\n")[0], /ordinary Stellar payment.*skips/);
});
