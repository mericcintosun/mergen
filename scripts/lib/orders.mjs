// The standing orders of a mandate contract, as anybody can find and run them from outside.
//
// The contract lists the orders of one payer, not all of them, and an id is a hash that cannot be
// counted up. But every new order leaves an "ordered" event with its id, and events are public. So
// the list comes from two places, because neither of them is enough alone:
//
// - Stellar's RPC server knows the newest order, and forgets an event after about seven days;
// - stellar.expert keeps the whole history, and can be some minutes behind.
//
// Nothing in this file needs a key, and nothing prints an id: an id leads to the number's
// identifier and to both wallets.

import { stellar } from "./stellar.mjs";

const { scValToNative, xdr } = stellar;

const HISTORY = "https://api.stellar.expert/explorer/testnet/contract";
const PAGE = 200;
const TRIES = 4;
/** The server forgets its oldest ledger while it is being asked. About eight minutes of room. */
const ROOM_LEDGERS = 100;

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---- Finding them.

/** The ids in a page of stellar.expert's history. They are decimal text there. */
export const idsInHistory = (records) =>
  records.filter(({ topics }) => topics?.[0] === "ordered").map(({ topics }) => String(topics[1]));

/** The ids in the events of an RPC server. Text as well: they do not fit in a JS number. */
export const idsInEvents = (events) =>
  events
    .map(({ topic }) => topic.map(scValToNative))
    .filter(([name]) => name === "ordered")
    .map(([, id]) => String(id));

/** One page of the history. It is a free service, so a "too many requests" is waited out. */
async function historyPage(url, { fetch, wait }) {
  let problem = "nothing";
  for (let attempt = 1; attempt <= TRIES; attempt++) {
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
    const records = res?.ok ? (await res.json().catch(() => null))?._embedded?.records : undefined;
    if (Array.isArray(records)) return records;
    problem = res ? res.status : "nothing";
    if (attempt === TRIES) break;
    const asked = Number(res?.headers.get("retry-after")) || 0;
    await wait(Math.min(Math.max(asked, 2 * attempt), 30) * 1000);
  }
  throw new Error(`the public history answered ${problem}`);
}

/** Every order that was ever made, from the public history. Throws when it cannot be read. */
export async function orderedEver(contractId, { fetch = globalThis.fetch, wait = pause } = {}) {
  const ids = [];
  let cursor = "";
  for (;;) {
    const url = new URL(`${HISTORY}/${contractId}/events`);
    url.searchParams.set("order", "asc");
    url.searchParams.set("limit", String(PAGE));
    if (cursor) url.searchParams.set("cursor", cursor);
    const records = await historyPage(url, { fetch, wait });
    ids.push(...idsInHistory(records));
    const next = records.at(-1)?.paging_token;
    // An empty page is the end. A page that leads to itself would never end.
    if (!next || next === cursor) return ids;
    cursor = next;
  }
}

/** The ledger that a cursor of `getEvents` stands at: its first number holds it, shifted. */
const ledgerAt = (cursor) => Number(BigInt(cursor.split("-")[0]) >> 32n);

/** The orders of the last days, from an RPC server. It looks at some thousand ledgers at a time. */
export async function orderedLately(server, contractId) {
  const topics = [[xdr.ScVal.scvSymbol("ordered").toXDR("base64"), "*", "*"]];
  const filters = [{ type: "contract", contractIds: [contractId], topics }];
  const { oldestLedger } = await server.getHealth();
  const ids = [];
  let from = { startLedger: oldestLedger + ROOM_LEDGERS };
  for (;;) {
    const { events, cursor, latestLedger } = await server.getEvents({
      ...from,
      filters,
      limit: PAGE,
    });
    ids.push(...idsInEvents(events));
    // A page without events still has a cursor, further on. The last one stands at the end.
    const done = !cursor || cursor === from.cursor;
    if (done || (events.length < PAGE && ledgerAt(cursor) >= latestLedger)) return ids;
    from = { cursor };
  }
}

/**
 * Every order from both places, each once. `missing` says which place could not be read: what the
 * other one knows can still be paid, and the caller says that the list was not complete.
 */
export async function findOrders(server, contractId, options) {
  const places = await Promise.allSettled([
    orderedLately(server, contractId),
    orderedEver(contractId, options),
  ]);
  return {
    ids: [...new Set(places.flatMap(({ value }) => value ?? []))],
    missing: places.filter(({ reason }) => reason).map(({ reason }) => reason.message),
  };
}

// ---- What to do with one.

/**
 * Where an order stands at `now`, in unix seconds. The contract counts in the same way:
 * - "gone":  it paid its last payment, or its payer stopped it;
 * - "later": the next payment is not due yet;
 * - "due":   it can be paid now. It waits until the payment after it would be due, then that
 *            one takes its place;
 * - "over":  the last payment waited that long as well. The contract refuses it for good.
 */
export function stateOf(order, now) {
  if (!order) return "gone";
  const [next, every, left] = [order.next_at, order.every_secs, order.left].map(Number);
  if (now < next) return "later";
  return now < next + every * left ? "due" : "over";
}

/** Why a payment that is due does not go out today. It is asked for again tomorrow. */
const WAITS = {
  100: "the number is not linked to anybody",
  101: "the number's link has ended, until the same wallet links it again",
  140: "somebody else has the number now",
  141: "the number leads into a shared account",
  9: "the payer's wallet does not allow it any more",
  10: "the payer does not have the money",
  13: "the person's wallet cannot hold this money yet",
};
/** Somebody else was faster: it was paid or stopped since the list was made. */
const TOO_LATE = [146, 147, 148];

/**
 * What came of one payment. The contract says no with a number, and mostly before anything is
 * sent: `code`, or in the words of the network, "Error(Contract, #101)".
 */
export function outcomeOf(err) {
  const code = err?.code ?? Number(/Error\(Contract, #(\d+)\)/.exec(err?.message ?? "")?.[1]);
  const hash = err?.hash ?? null;
  if (WAITS[code]) return { how: "waits", why: WAITS[code], hash };
  if (TOO_LATE.includes(code)) return { how: "settled", why: null, hash };
  return { how: "failed", why: err?.message ?? "error", hash };
}

/**
 * Makes the payment of each of these orders, one after the other and each once. `pay` gets an id
 * and returns the hash of the transaction, or throws. One that fails does not stop the others.
 * None is tried again here: when an answer got lost nobody knows yet whether it was paid.
 */
export async function payEach(ids, pay) {
  const outcomes = [];
  for (const id of new Set(ids)) {
    outcomes.push(
      await pay(id).then(
        (hash) => ({ how: "paid", why: null, hash }),
        (err) => outcomeOf(err),
      ),
    );
  }
  return outcomes;
}

/** How many there are of each kind: `{ later: 10, gone: 41 }`. */
export function counted(kinds) {
  const counts = {};
  for (const kind of kinds) counts[kind] = (counts[kind] ?? 0) + 1;
  return counts;
}
