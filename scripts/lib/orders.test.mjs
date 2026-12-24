// Run: pnpm test:scripts
//
// Finding standing orders and deciding about them, with a network that is played: no request
// leaves this machine.

import assert from "node:assert/strict";
import { test } from "node:test";
import { LedgerError } from "./ledger.mjs";
import {
  counted,
  findOrders,
  orderedEver,
  orderedLately,
  outcomeOf,
  payEach,
  stateOf,
} from "./orders.mjs";
import { stellar } from "./stellar.mjs";

const { Keypair, nativeToScVal } = stellar;
const CONTRACT = "CB5EKXQSJCD2F3CLCQDZKLVWERCUV2AFY6CFDXMQKDSE2OLGYOPNYJUM";
const PAYER = Keypair.random().publicKey();

// ---- The two places as they answer.

/** Ids as the contract gives them out: far beyond what a JS number can hold. */
const [OLD, MIDDLE, NEW] = ["718240249085088569", "9007199254740993", "18446744073709551615"];

const inHistory = (name, id, token = `${name}-${id}`) => ({
  topics: [name, id, PAYER],
  paging_token: token,
});
const inEvents = (name, id) => ({
  topic: [
    nativeToScVal(name, { type: "symbol" }),
    nativeToScVal(BigInt(id), { type: "u64" }),
    nativeToScVal(PAYER, { type: "address" }),
  ],
});
/** A cursor of the RPC server that stands at the end of this ledger. */
const cursorAt = (ledger) => `${String((BigInt(ledger) << 32n) - 1n).padStart(19, "0")}-42`;

const page = (records) => Response.json({ _embedded: { records } });

/** A history that gives these answers one after the other, and what it was asked. */
function history(...answers) {
  const asked = [];
  const waited = [];
  const fetch = async (url) => {
    asked.push(new URL(url).searchParams.get("cursor"));
    const answer = answers.shift();
    if (answer === "lost") throw new TypeError("fetch failed");
    return answer ?? page([]);
  };
  return { asked, waited, options: { fetch, wait: async (ms) => void waited.push(ms) } };
}

/** An RPC server that keeps ledgers 1000 to 9000 and answers with these pages. */
function server(...pages) {
  const asked = [];
  return {
    asked,
    getHealth: async () => ({ oldestLedger: 1000, latestLedger: 9000 }),
    getEvents: async ({ startLedger, cursor }) => {
      asked.push(startLedger ?? cursor);
      return { latestLedger: 9000, ...pages.shift() };
    },
  };
}

test("the history is read to its end, and only what was ordered counts", async () => {
  const played = history(
    page([inHistory("ordered", OLD), inHistory("allowed", "5"), inHistory("ran", OLD, "p1")]),
    page([inHistory("stopped", OLD), inHistory("ordered", MIDDLE, "p2")]),
    page([]),
  );
  assert.deepEqual(await orderedEver(CONTRACT, played.options), [OLD, MIDDLE]);
  assert.deepEqual(played.asked, [null, "p1", "p2"]);
});

test("a history that is busy or lost is asked again, and it waits as long as it is told", async () => {
  const busy = new Response("", { status: 429, headers: { "retry-after": "7" } });
  const played = history("lost", busy, page([inHistory("ordered", OLD, "p1")]));
  assert.deepEqual(await orderedEver(CONTRACT, played.options), [OLD]);
  assert.deepEqual(played.waited, [2_000, 7_000]);
});

test("a history that stays away is an error, not an empty list", async () => {
  const away = () => new Response("", { status: 503 });
  const played = history(away(), away(), away(), away());
  await assert.rejects(orderedEver(CONTRACT, played.options), /the public history answered 503/);
});

test("an answer without events is not the end for an RPC server: its cursor goes on", async () => {
  const rpc = server(
    { events: [], cursor: cursorAt(5000) },
    { events: [inEvents("ordered", NEW)], cursor: cursorAt(8000) },
    { events: [], cursor: cursorAt(9001) },
  );
  assert.deepEqual(await orderedLately(rpc, CONTRACT), [NEW]);
  // It starts a little after the oldest ledger, which is gone by the time it is asked for.
  assert.deepEqual(rpc.asked, [1100, cursorAt(5000), cursorAt(8000)]);
});

test("an order that both places know is there once", async () => {
  const rpc = server({
    events: [inEvents("ordered", MIDDLE), inEvents("ordered", NEW)],
    cursor: cursorAt(9001),
  });
  const played = history(page([inHistory("ordered", OLD), inHistory("ordered", MIDDLE, "p1")]));
  const { ids, missing } = await findOrders(rpc, CONTRACT, played.options);
  assert.deepEqual([...ids].sort(), [OLD, NEW, MIDDLE].sort());
  assert.deepEqual(missing, []);
});

test("without one of the places the other one still counts, and it says what is missing", async () => {
  const rpc = server();
  rpc.getHealth = async () => {
    throw new Error("socket hang up");
  };
  const played = history(page([inHistory("ordered", OLD, "p1")]));
  assert.deepEqual(await findOrders(rpc, CONTRACT, played.options), {
    ids: [OLD],
    missing: ["socket hang up"],
  });
});

// ---- One order.

const order = (over) => ({ next_at: 1_000n, every_secs: 100n, left: 3, ...over });

test("an order is due from its date until the last payment has waited a whole period", () => {
  assert.equal(stateOf(null, 1_000), "gone");
  assert.equal(stateOf(order(), 999), "later");
  assert.equal(stateOf(order(), 1_000), "due");
  // Two payments were missed and the third can still be made.
  assert.equal(stateOf(order(), 1_299), "due");
  assert.equal(stateOf(order(), 1_300), "over");
  assert.equal(stateOf(order({ left: 1 }), 1_100), "over");
});

const refused = (code) =>
  new LedgerError(`the network refused it: HostError: Error(Contract, #${code})`);

test("what the contract or the token says no to is told apart from what went wrong", () => {
  for (const [code, why] of [
    [100, /not linked/],
    [101, /has ended/],
    [140, /somebody else/],
    [10, /does not have the money/],
  ]) {
    const { how, why: said } = outcomeOf(refused(code));
    assert.equal(how, "waits");
    assert.match(said, why);
  }
  for (const code of [146, 147, 148]) assert.equal(outcomeOf(refused(code)).how, "settled");
  assert.deepEqual(outcomeOf(new Error("socket hang up")), {
    how: "failed",
    why: "socket hang up",
    hash: null,
  });
  // A number that nobody expects here is not a reason to wait quietly.
  assert.equal(outcomeOf(refused(142)).how, "failed");
});

test("a ledger that took it and said no: the number is asked for afterwards, the link stays", () => {
  const err = Object.assign(new LedgerError("the call failed on the ledger.", "ab12"), {
    code: 147,
  });
  assert.deepEqual(outcomeOf(err), {
    how: "settled",
    why: null,
    hash: "ab12",
  });
});

test("one that fails does not stop the others, and none is paid twice", async () => {
  const asked = [];
  const outcomes = await payEach([OLD, MIDDLE, OLD, NEW], async (id) => {
    asked.push(id);
    if (id === OLD) throw new Error("the network could not be asked");
    if (id === MIDDLE) throw refused(101);
    return "cd34";
  });
  assert.deepEqual(asked, [OLD, MIDDLE, NEW]);
  assert.deepEqual(
    outcomes.map(({ how, hash }) => [how, hash]),
    [
      ["failed", null],
      ["waits", null],
      ["paid", "cd34"],
    ],
  );
  assert.deepEqual(counted(outcomes.map(({ how }) => how)), { failed: 1, waits: 1, paid: 1 });
  // An id is private: it leads to the number and to both wallets. What is printed has none.
  assert.ok(!JSON.stringify(outcomes).includes(NEW));
});
