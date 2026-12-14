import { describe, expect, it } from "vitest";
import {
  canReview,
  claimSteps,
  createInitialState,
  currenciesNow,
  incomingTotals,
  reducer,
  trailCurrent,
  type Event,
  type LookupResult,
  type RecordInfo,
  type State,
} from "./machine";

// Fictional numbers only: the UK drama range +44 7700 900 000 to 999.
const OWN = "+447700900214";
const SAMPLE = "+447700900100";
const OWNER = "GOWNERAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA7QK4";
const PAYER = "GPAYERAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPAY1";
const NOW = Date.parse("2026-12-11T20:00:00Z");
const DAY = 24 * 60 * 60 * 1000;

function record(ownerSinceMs: number, owner = OWNER): RecordInfo {
  return {
    identifier: "a".repeat(64),
    owner,
    source: "demo",
    claimedAt: new Date(ownerSinceMs).toISOString(),
    ownerSince: new Date(ownerSinceMs).toISOString(),
    expiresAt: new Date(ownerSinceMs + DAY).toISOString(),
  };
}

function run(state: State, ...events: Event[]): State {
  return events.reduce(reducer, state);
}

function lookingSeq(state: State): number {
  const l = state.pay.lookup;
  if (l.status !== "looking") throw new Error(`expected looking, got ${l.status}`);
  return l.seq;
}

function lookupDone(state: State, result: LookupResult): State {
  return reducer(state, { type: "LOOKUP_RESULT", seq: lookingSeq(state), result, at: NOW });
}

const guestReady: Event[] = [
  { type: "GUEST_STEP", step: "keys", at: NOW },
  { type: "GUEST_STEP", step: "funding", at: NOW },
  {
    type: "GUEST_READY",
    owner: OWNER,
    payer: PAYER,
    fundingHash: "f".repeat(64),
    fundingHref: "https://x/tx/f",
    dollars: true,
    at: NOW,
  },
];

/** What arrived so far, in XLM: most of these tests run without the pay contract. */
const total = (s: State) => incomingTotals(s).find((t) => t.currency === "XLM")?.amount ?? 0;

function claimed(): State {
  return run(
    createInitialState(),
    { type: "TAKE_NUMBER" },
    ...guestReady,
    { type: "CLAIM_WRITING" },
    { type: "CLAIM_SUCCEEDED", number: OWN, record: record(NOW), at: NOW },
  );
}

describe("initial state", () => {
  it("opens on My number with the trail at step 1 and the Pay side prefilled with the sample", () => {
    const s = createInitialState();
    expect(s.tab).toBe("mine");
    expect(s.mine.kind).toBe("take");
    expect(trailCurrent(s.trail)).toBe(0);
    expect(s.trail.view).toBe("collapsed");
    expect(s.pay.prefill).toBe("sample");
    expect(s.pay.amount).toBe(1);
    expect(s.pay.national).toBe("7700900100");
    expect(s.pay.lookup).toMatchObject({ status: "looking", e164: SAMPLE });
    expect(s.guest.owner).toBeNull();
  });
});

describe("claim", () => {
  it("advances the three steps only on real results", () => {
    let s = reducer(createInitialState(), { type: "TAKE_NUMBER" });
    expect(s.mine.kind).toBe("claiming");
    expect(claimSteps(s).map((x) => x.state)).toEqual(["pending", "pending", "pending"]);
    s = reducer(s, guestReady[0]!);
    expect(claimSteps(s).map((x) => x.state)).toEqual(["active", "pending", "pending"]);
    s = reducer(s, guestReady[1]!);
    expect(claimSteps(s).map((x) => x.state)).toEqual(["done", "active", "pending"]);
    s = reducer(s, guestReady[2]!);
    expect(claimSteps(s).map((x) => x.state)).toEqual(["done", "done", "pending"]);
    s = reducer(s, { type: "CLAIM_WRITING" });
    expect(claimSteps(s).map((x) => x.state)).toEqual(["done", "done", "active"]);
    s = reducer(s, { type: "CLAIM_SUCCEEDED", number: OWN, record: record(NOW), at: NOW });
    expect(s.mine).toMatchObject({ kind: "claimed", claim: { number: OWN } });
    expect(s.trail.done).toEqual([true, false, false, false]);
    expect(trailCurrent(s.trail)).toBe(1);
    expect(s.guest).toMatchObject({ phase: "ready", owner: OWNER, payer: PAYER });
  });

  it("funding error keeps the keys step done and says nothing was written", () => {
    const s = run(createInitialState(), { type: "TAKE_NUMBER" }, guestReady[0]!, guestReady[1]!, {
      type: "GUEST_FAILED",
      at: NOW,
    });
    expect(s.mine).toMatchObject({ kind: "claiming", error: { step: "funding" } });
    expect(claimSteps(s).map((x) => x.state)).toEqual(["done", "error", "pending"]);
    expect(s.trail.done[0]).toBe(false);
    expect(s.activity).toEqual([]); // nothing happened, so Activity lists nothing
    const retried = reducer(s, { type: "CLAIM_RETRY" });
    expect(retried.mine).toMatchObject({ kind: "claiming", error: null });
    expect(retried.guest.phase).toBe("idle");
  });

  it("writing error keeps keys and funding done", () => {
    const s = run(
      createInitialState(),
      { type: "TAKE_NUMBER" },
      ...guestReady,
      { type: "CLAIM_WRITING" },
      { type: "CLAIM_FAILED", reason: "rate_limited", retryAfter: 30, at: NOW },
    );
    expect(s.mine).toMatchObject({
      kind: "claiming",
      writing: "error",
      error: { step: "writing", reason: "rate_limited", retryUntil: NOW + 30_000 },
    });
    expect(claimSteps(s).map((x) => x.state)).toEqual(["done", "done", "error"]);
    const retried = reducer(s, { type: "CLAIM_RETRY" });
    expect(retried.guest.phase).toBe("ready");
    expect(claimSteps(retried).map((x) => x.state)).toEqual(["done", "done", "pending"]);
  });

  it("ignores a second take while claiming", () => {
    const s = reducer(createInitialState(), { type: "TAKE_NUMBER" });
    expect(reducer(s, { type: "TAKE_NUMBER" })).toBe(s);
  });
});

describe("pay entry", () => {
  it("keypad edits start a new lookup only for a complete number", () => {
    let s = reducer(createInitialState(), { type: "KEYPAD_CLEAR" });
    expect(s.pay.lookup.status).toBe("incomplete");
    for (const d of "770090021") s = reducer(s, { type: "KEYPAD_DIGIT", digit: d });
    expect(s.pay.lookup.status).toBe("incomplete");
    expect(canReview(s)).toBe(false);
    s = reducer(s, { type: "KEYPAD_DIGIT", digit: "4" });
    expect(s.pay.lookup).toMatchObject({ status: "looking", e164: OWN });
    s = reducer(s, { type: "KEYPAD_BACKSPACE" });
    expect(s.pay.lookup.status).toBe("incomplete");
    expect(s.pay.prefill).toBeNull();
  });

  it("pasted text sets the country and digits", () => {
    const s = reducer(createInitialState(), {
      type: "ENTRY_PASTED",
      country: "GB",
      national: "7700 900 214",
    });
    expect(s.pay.national).toBe("7700900214");
    expect(s.pay.lookup).toMatchObject({ status: "looking", e164: OWN });

    // A pasted "+" with no country behind it yet stays as typed.
    const plus = reducer(s, { type: "ENTRY_PASTED", country: "GB", national: " +9 " });
    expect(plus.pay).toMatchObject({ country: "GB", national: "+9", prefill: null });
    expect(plus.pay.lookup.status).toBe("incomplete");
  });

  it("the first key typed over a prefilled number replaces it", () => {
    const sample = createInitialState();
    expect(sample.pay).toMatchObject({ prefill: "sample", national: "7700900100" });
    const typed = reducer(sample, { type: "KEYPAD_DIGIT", digit: "7" });
    expect(typed.pay).toMatchObject({ country: "GB", national: "7", prefill: null });
    expect(typed.pay.lookup.status).toBe("incomplete");
    // From then on digits are added to what was typed.
    expect(reducer(typed, { type: "KEYPAD_DIGIT", digit: "7" }).pay.national).toBe("77");

    const own = reducer(claimed(), { type: "PAY_OWN" });
    expect(own.pay).toMatchObject({ prefill: "own", national: "7700900214" });
    expect(reducer(own, { type: "KEYPAD_DIGIT", digit: "0" }).pay).toMatchObject({
      national: "0",
      prefill: null,
    });

    // A key that types nothing leaves the prefilled number alone.
    expect(reducer(sample, { type: "KEYPAD_DIGIT", digit: "x" })).toBe(sample);
  });

  it("Backspace keeps editing a prefilled number", () => {
    let s = reducer(createInitialState(), { type: "KEYPAD_BACKSPACE" });
    expect(s.pay).toMatchObject({ national: "770090010", prefill: null });
    expect(s.pay.lookup.status).toBe("incomplete");
    s = reducer(s, { type: "KEYPAD_DIGIT", digit: "5" });
    expect(s.pay.national).toBe("7700900105");
    expect(s.pay.lookup).toMatchObject({ status: "looking", e164: "+447700900105" });
  });

  it("an international number typed on the keypad chooses its country", () => {
    // "+" replaces the prefilled sample; "+90" is Türkiye.
    let s = reducer(createInitialState(), { type: "KEYPAD_DIGIT", digit: "+" });
    expect(s.pay).toMatchObject({ country: "GB", national: "+", prefill: null });
    s = reducer(s, { type: "KEYPAD_DIGIT", digit: "9" });
    expect(s.pay).toMatchObject({ country: "GB", national: "+9" });
    s = reducer(s, { type: "KEYPAD_DIGIT", digit: "0" });
    expect(s.pay).toMatchObject({ country: "TR", national: "" });
    s = reducer(s, { type: "KEYPAD_DIGIT", digit: "5" });
    expect(s.pay).toMatchObject({ country: "TR", national: "5" });
    // A "+" is a key only at the very start.
    expect(reducer(s, { type: "KEYPAD_DIGIT", digit: "+" })).toBe(s);

    // The same with the exit code, and the whole fictional number after it.
    s = reducer(s, { type: "KEYPAD_CLEAR" });
    for (const d of "00447700900214") s = reducer(s, { type: "KEYPAD_DIGIT", digit: d });
    expect(s.pay).toMatchObject({ country: "GB", national: "7700900214" });
    expect(s.pay.lookup).toMatchObject({ status: "looking", e164: OWN });

    // Backspace takes an unfinished "+…" apart again.
    s = run(s, { type: "KEYPAD_CLEAR" }, { type: "KEYPAD_DIGIT", digit: "+" });
    s = run(s, { type: "KEYPAD_DIGIT", digit: "9" }, { type: "KEYPAD_BACKSPACE" });
    expect(s.pay.national).toBe("+");
    expect(reducer(s, { type: "KEYPAD_BACKSPACE" }).pay.national).toBe("");
  });

  it("a number with the national leading zero is complete too", () => {
    let s = reducer(createInitialState(), { type: "KEYPAD_CLEAR" });
    for (const d of "0770090021") s = reducer(s, { type: "KEYPAD_DIGIT", digit: d });
    expect(s.pay.lookup.status).toBe("incomplete");
    s = reducer(s, { type: "KEYPAD_DIGIT", digit: "4" });
    expect(s.pay.national).toBe("07700900214");
    expect(s.pay.lookup).toMatchObject({ status: "looking", e164: OWN });
    // One digit more is too many: nothing to look up, nothing to review.
    s = reducer(s, { type: "KEYPAD_DIGIT", digit: "4" });
    expect(s.pay.lookup.status).toBe("incomplete");
    expect(canReview(s)).toBe(false);
  });

  it("changing the country keeps typed digits and drops a prefilled number", () => {
    // The sample is a UK number: it does not move to another country.
    const sample = createInitialState();
    const moved = reducer(sample, { type: "COUNTRY_CHANGED", country: "TR" });
    expect(moved.pay).toMatchObject({ country: "TR", national: "", prefill: null });
    expect(moved.pay.lookup.status).toBe("incomplete");
    expect(reducer(sample, { type: "COUNTRY_CHANGED", country: "GB" })).toBe(sample);

    // Digits the person typed stay.
    let s = reducer(sample, { type: "KEYPAD_CLEAR" });
    for (const d of "555") s = reducer(s, { type: "KEYPAD_DIGIT", digit: d });
    s = reducer(s, { type: "COUNTRY_CHANGED", country: "US" });
    expect(s.pay).toMatchObject({ country: "US", national: "555" });

    // An unfinished "+…" was naming a country; the picker now has.
    s = run(s, { type: "KEYPAD_CLEAR" }, { type: "KEYPAD_DIGIT", digit: "+" });
    s = run(s, { type: "KEYPAD_DIGIT", digit: "9" }, { type: "COUNTRY_CHANGED", country: "FR" });
    expect(s.pay).toMatchObject({ country: "FR", national: "" });
  });

  it("drops a stale lookup result", () => {
    const s0 = createInitialState();
    const oldSeq = lookingSeq(s0);
    const s1 = run(s0, { type: "KEYPAD_BACKSPACE" }, { type: "KEYPAD_DIGIT", digit: "0" });
    const s2 = reducer(s1, {
      type: "LOOKUP_RESULT",
      seq: oldSeq,
      result: { status: "none", path: "server" },
      at: NOW,
    });
    expect(s2).toBe(s1);
  });

  it("clamps the amount between 1 and 100 XLM", () => {
    expect(reducer(createInitialState(), { type: "AMOUNT_CHANGED", amount: 0 }).pay.amount).toBe(1);
    expect(reducer(createInitialState(), { type: "AMOUNT_CHANGED", amount: 500 }).pay.amount).toBe(
      100,
    );
  });

  it("keeps the lookup path with the result", () => {
    const s = lookupDone(createInitialState(), {
      status: "found",
      path: "blind",
      e164: SAMPLE,
      record: record(NOW - 30 * DAY),
      destination: OWNER,
    });
    expect(s.pay.lookup).toMatchObject({
      status: "done",
      result: { status: "found", path: "blind" },
    });
    expect(canReview(s)).toBe(true);
  });
});

describe("trays", () => {
  const oldRecord = {
    status: "found",
    path: "server",
    e164: SAMPLE,
    record: record(NOW - 30 * DAY),
    destination: OWNER,
  } as const;

  it("an older record opens confirm; hold sends; success shows the receipt", () => {
    let s = lookupDone(run(createInitialState(), ...guestReady), oldRecord);
    s = reducer(s, { type: "REVIEW", now: NOW });
    expect(s.pay.tray).toMatchObject({ kind: "confirm", isNew: false, amount: 1 });
    s = reducer(s, { type: "SEND_CONFIRMED" });
    expect(s.pay.tray).toMatchObject({ kind: "sending", stage: "signing" });
    expect(reducer(s, { type: "TRAY_CLOSED" })).toBe(s); // cannot close while sending
    expect(reducer(s, { type: "TAB_CHANGED", tab: "mine" })).toBe(s);
    s = reducer(s, {
      type: "SEND_SUCCEEDED",
      hash: "h".repeat(64),
      href: "https://x/tx/h",
      at: NOW,
    });
    expect(s.pay.tray).toMatchObject({
      kind: "receipt",
      recipient: { path: "server" },
    });
    expect(s.activity).toMatchObject([
      { kind: "sent", amount: 1, number: SAMPLE, note: null, href: "https://x/tx/h", at: NOW },
    ]);
    // A local send does not complete "Get paid": only the watcher does.
    expect(s.trail.done[1]).toBe(false);
    s = reducer(s, { type: "TRAY_CLOSED" });
    expect(s.pay.tray.kind).toBe("closed");
  });

  it("a record under 7 days opens confirm with the caution flag", () => {
    let s = lookupDone(createInitialState(), { ...oldRecord, record: record(NOW - 3 * 60 * 1000) });
    s = reducer(s, { type: "REVIEW", now: NOW });
    expect(s.pay.tray).toMatchObject({ kind: "confirm", isNew: true });
    const cancelled = reducer(s, { type: "TRAY_CLOSED" });
    expect(cancelled.pay.tray.kind).toBe("closed");
  });

  it("a failed send keeps the tray open and never resends by itself", () => {
    let s = lookupDone(run(createInitialState(), ...guestReady), oldRecord);
    s = run(s, { type: "REVIEW", now: NOW }, { type: "SEND_CONFIRMED" });
    s = reducer(s, { type: "SEND_FAILED", code: "op_underfunded", unknown: false, at: NOW });
    expect(s.pay.tray).toMatchObject({ kind: "failed", code: "op_underfunded", unknown: false });
    expect(s.activity).toEqual([]); // nothing was sent, so Activity lists nothing
    s = reducer(s, { type: "SEND_RETRY" });
    expect(s.pay.tray.kind).toBe("sending");
  });

  it("an unconfirmed submit is marked unknown, not 'nothing was sent'", () => {
    let s = lookupDone(run(createInitialState(), ...guestReady), oldRecord);
    s = run(s, { type: "REVIEW", now: NOW }, { type: "SEND_CONFIRMED" });
    s = reducer(s, {
      type: "SEND_FAILED",
      code: "network",
      unknown: true,
      at: NOW,
      href: "https://x/tx/h",
    });
    expect(s.pay.tray).toMatchObject({ kind: "failed", unknown: true });
    expect(s.activity).toMatchObject([
      { kind: "unconfirmed", amount: 1, number: SAMPLE, href: "https://x/tx/h" },
    ]);
  });

  it("sending without guest keys starts at the wallet stage; funding failure says nothing was sent", () => {
    let s = lookupDone(createInitialState(), oldRecord);
    s = run(s, { type: "REVIEW", now: NOW }, { type: "SEND_CONFIRMED" });
    expect(s.pay.tray).toMatchObject({ kind: "sending", stage: "wallet" });
    s = run(s, guestReady[0]!, guestReady[1]!, { type: "GUEST_FAILED", at: NOW });
    expect(s.pay.tray).toMatchObject({ kind: "failed", code: "funding", unknown: false });
  });

  it.each([
    [{ status: "none", path: "server" }, "none"],
    [{ status: "expired", path: "blind", expiredAt: "2026-12-10T00:00:00Z" }, "expired"],
    [{ status: "conflict", path: "server" }, "conflict"],
    [{ status: "rate_limited", retryAfter: 60 }, "rate_limited"],
    [{ status: "unavailable" }, "unavailable"],
  ] as const)(
    "lookup %o opens the %s outcome and records that nothing was sent",
    (result, outcome) => {
      let s = lookupDone(createInitialState(), result);
      s = reducer(s, { type: "REVIEW", now: NOW });
      expect(s.pay.tray).toMatchObject({
        kind: "outcome",
        outcome,
        nothingSent: true,
        afterRevoke: false,
      });
      expect(s.activity).toEqual([]); // no payment was built, so Activity lists nothing
      if (outcome === "rate_limited")
        expect(s.pay.tray).toMatchObject({ retryUntil: NOW + 60_000 });
      if (outcome === "expired")
        expect(s.pay.tray).toMatchObject({ expiredAt: "2026-12-10T00:00:00Z" });
    },
  );

  it("try again re-runs the lookup; pay a different number clears the entry", () => {
    let s = lookupDone(createInitialState(), { status: "unavailable" });
    s = reducer(s, { type: "REVIEW", now: NOW });
    const retried = reducer(s, { type: "LOOKUP_RETRY" });
    expect(retried.pay.tray.kind).toBe("closed");
    expect(retried.pay.lookup.status).toBe("looking");
    const cleared = reducer(s, { type: "DIFFERENT_NUMBER" });
    expect(cleared.pay.national).toBe("");
    expect(cleared.pay.lookup.status).toBe("incomplete");
  });

  it("an invalid lookup cannot be reviewed", () => {
    const s = lookupDone(createInitialState(), { status: "invalid", path: "server" });
    expect(canReview(s)).toBe(false);
    expect(reducer(s, { type: "REVIEW", now: NOW })).toBe(s);
  });
});

describe("the whole trail", () => {
  it("claim -> get paid -> revoke -> pay again finds no one and sends nothing", () => {
    // 1. claim
    let s = claimed();
    expect(trailCurrent(s.trail)).toBe(1);

    // "Pay it with our test wallet": Pay with the own number and 1 XLM.
    s = reducer(s, { type: "PAY_OWN" });
    expect(s.tab).toBe("pay");
    expect(s.pay).toMatchObject({
      prefill: "own",
      amount: 1,
      lookup: { status: "looking", e164: OWN },
    });
    s = lookupDone(s, {
      status: "found",
      path: "server",
      e164: OWN,
      record: record(NOW),
      destination: OWNER,
    });
    s = reducer(s, { type: "REVIEW", now: NOW + 60_000 });
    expect(s.pay.tray).toMatchObject({ kind: "confirm", isNew: true });
    s = reducer(s, { type: "SEND_CONFIRMED" });
    s = reducer(s, {
      type: "SEND_SUCCEEDED",
      hash: "b".repeat(64),
      href: "https://x/tx/b",
      at: NOW,
    });
    expect(s.trail.done[1]).toBe(false);

    // 2. the watcher sees the payment arrive
    s = reducer(s, { type: "WATCHER_STATUS", status: "live" });
    const arrival: Event = {
      type: "PAYMENT_ARRIVED",
      payment: {
        id: "op1",
        hash: "b".repeat(64),
        from: PAYER,
        amount: "1.0000000",
        currency: "XLM",
        at: new Date(NOW).toISOString(),
        memo: null,
      },
      via: "stream",
      href: "https://x/tx/b",
      at: NOW,
    };
    s = reducer(s, arrival);
    expect(s.trail.done).toEqual([true, true, false, false]);
    expect(s.incoming.items[0]).toMatchObject({ id: "op1", fromTestWallet: true });
    expect(total(s)).toBe(1);
    expect(s.incoming.lastArrivedId).toBe("op1");
    expect(reducer(s, { ...arrival, via: "poll" })).toBe(s); // deduplicated
    s = reducer(s, { type: "TRAY_CLOSED" });

    // 3. revoke, then the reader checks that ran
    s = run(s, { type: "TAB_CHANGED", tab: "mine" }, { type: "REVOKE_REQUESTED" });
    expect(s.mine.kind).toBe("revoking");
    s = reducer(s, { type: "REVOKE_SUCCEEDED", revokedAt: new Date(NOW).toISOString(), at: NOW });
    expect(s.mine).toMatchObject({ kind: "revoked", readers: [] });
    expect(s.trail.done).toEqual([true, true, true, false]);
    s = run(
      s,
      { type: "READER_STARTED", id: "thisApp" },
      { type: "READER_STARTED", id: "walletLookup" },
      { type: "READER_RESULT", id: "thisApp", status: "not-found", at: NOW },
      { type: "READER_RESULT", id: "walletLookup", status: "not-found", at: NOW },
    );
    expect(s.mine.kind === "revoked" && s.mine.readers).toEqual([
      { id: "thisApp", status: "not-found" },
      { id: "walletLookup", status: "not-found" },
    ]);

    // 4. pay again: the lookup finds no one, no transaction is built
    s = reducer(s, { type: "PAY_AGAIN" });
    expect(s.tab).toBe("pay");
    expect(s.pay.lookup).toMatchObject({ status: "looking", e164: OWN });
    s = lookupDone(s, { status: "none", path: "server" });
    s = reducer(s, { type: "REVIEW", now: NOW });
    expect(s.pay.tray).toMatchObject({
      kind: "outcome",
      outcome: "none",
      afterRevoke: true,
      nothingSent: true,
    });
    expect(s.trail.done).toEqual([true, true, true, true]);
    expect(trailCurrent(s.trail)).toBe("done");
    // Activity lists what really happened, newest first, and nothing else.
    expect(s.activity.map((a) => a.kind)).toEqual(["unlinked", "received", "sent", "linked"]);
    expect(s.activity).toMatchObject([
      { kind: "unlinked", number: OWN },
      { kind: "received", amount: "1.0000000", href: "https://x/tx/b" },
      { kind: "sent", amount: 1, number: OWN, href: "https://x/tx/b" },
      { kind: "linked", number: OWN },
    ]);

    // restart: a fresh loop, keys kept in memory
    s = reducer(s, { type: "TRAY_CLOSED" });
    const restarted = reducer(s, { type: "TRAIL_RESTARTED" });
    expect(restarted.mine.kind).toBe("take");
    expect(restarted.trail).toEqual({ done: [false, false, false, false], view: "expanded" });
    expect(restarted.guest.phase).toBe("ready");
    expect(restarted.incoming.items).toEqual([]);
    expect(restarted.activity).toBe(s.activity); // the visit's history stays
  });

  it("a revoke failure keeps the record and says so", () => {
    let s = run(
      claimed(),
      { type: "REVOKE_REQUESTED" },
      { type: "REVOKE_FAILED", reason: "failed", at: NOW },
    );
    expect(s.mine).toMatchObject({ kind: "claimed", revokeError: "failed" });
    expect(s.trail.done[2]).toBe(false);
    s = reducer(s, { type: "REVOKE_RETRY" });
    expect(s.mine.kind).toBe("revoking");
  });

  it("pay again on someone else's unclaimed number does not finish the trail", () => {
    let s = run(
      claimed(),
      { type: "REVOKE_REQUESTED" },
      { type: "REVOKE_SUCCEEDED", revokedAt: "x", at: NOW },
    );
    s = reducer(s, { type: "PAY_SAMPLE" });
    s = lookupDone(s, { status: "none", path: "server" });
    s = reducer(s, { type: "REVIEW", now: NOW });
    expect(s.pay.tray).toMatchObject({ outcome: "none", afterRevoke: false });
    expect(s.trail.done[3]).toBe(false);
  });

  it("only readers that ran are listed", () => {
    let s = run(
      claimed(),
      { type: "REVOKE_REQUESTED" },
      { type: "REVOKE_SUCCEEDED", revokedAt: "x", at: NOW },
    );
    s = run(
      s,
      { type: "READER_STARTED", id: "thisApp" },
      { type: "READER_RESULT", id: "walletLookup", status: "not-found", at: NOW },
    );
    expect(s.mine.kind === "revoked" && s.mine.readers).toEqual([
      { id: "thisApp", status: "checking" },
    ]);
  });

  it("the trail can be expanded, collapsed, hidden and shown", () => {
    let s = reducer(createInitialState(), { type: "TRAIL_EXPANDED" });
    expect(s.trail.view).toBe("expanded");
    s = reducer(s, { type: "TRAIL_COLLAPSED" });
    expect(s.trail.view).toBe("collapsed");
    s = reducer(s, { type: "TRAIL_HIDDEN" });
    expect(s.trail.view).toBe("hidden");
    s = reducer(s, { type: "TRAIL_SHOWN" });
    expect(s.trail.view).toBe("collapsed");
  });
});

describe("the note", () => {
  const found = {
    status: "found",
    path: "server",
    e164: SAMPLE,
    record: record(NOW - 30 * DAY),
    destination: OWNER,
  } as const;
  const ready = () => lookupDone(run(createInitialState(), ...guestReady), found);
  const sent: Event = {
    type: "SEND_SUCCEEDED",
    hash: "h".repeat(64),
    href: "https://x/tx/h",
    at: NOW,
  };

  it("starts empty and is kept as typed, on one line and never over 28 bytes", () => {
    let s = createInitialState();
    expect(s.pay.note).toBe("");
    s = reducer(s, { type: "NOTE_CHANGED", note: "Lunch, " });
    expect(s.pay.note).toBe("Lunch, ");
    s = reducer(s, { type: "NOTE_CHANGED", note: "Lunch,\nthanks" });
    expect(s.pay.note).toBe("Lunch, thanks");
    s = reducer(s, { type: "NOTE_CHANGED", note: "x".repeat(40) });
    expect(s.pay.note).toBe("x".repeat(28));
    expect(reducer(s, { type: "NOTE_CHANGED", note: "x".repeat(41) })).toBe(s);
  });

  it("travels trimmed from confirm to the receipt, then the field is empty again", () => {
    let s = reducer(ready(), { type: "NOTE_CHANGED", note: "Lunch, thanks  " });
    s = reducer(s, { type: "REVIEW", now: NOW });
    expect(s.pay.tray).toMatchObject({ kind: "confirm", note: "Lunch, thanks" });
    s = reducer(s, { type: "SEND_CONFIRMED" });
    expect(s.pay.tray).toMatchObject({ kind: "sending", note: "Lunch, thanks" });
    expect(s.pay.note).toBe("Lunch, thanks  ");
    s = reducer(s, sent);
    expect(s.pay.tray).toMatchObject({ kind: "receipt", note: "Lunch, thanks" });
    expect(s.pay.note).toBe("");
    s = reducer(s, { type: "TRAY_CLOSED" });
    expect(s.pay.note).toBe("");
  });

  it("no note, or only spaces, means the payment carries none", () => {
    let s = reducer(ready(), { type: "REVIEW", now: NOW });
    expect(s.pay.tray).toMatchObject({ kind: "confirm", note: null });
    s = reducer(reducer(ready(), { type: "NOTE_CHANGED", note: "   " }), {
      type: "REVIEW",
      now: NOW,
    });
    expect(s.pay.tray).toMatchObject({ kind: "confirm", note: null });
  });

  it("cannot change while a payment is being reviewed or sent", () => {
    let s = reducer(ready(), { type: "NOTE_CHANGED", note: "Lunch" });
    s = reducer(s, { type: "REVIEW", now: NOW });
    expect(reducer(s, { type: "NOTE_CHANGED", note: "Dinner" })).toBe(s);
    s = reducer(s, { type: "SEND_CONFIRMED" });
    expect(reducer(s, { type: "NOTE_CHANGED", note: "Dinner" })).toBe(s);
  });

  it("stays with a failed payment, so trying again sends the same note", () => {
    let s = reducer(ready(), { type: "NOTE_CHANGED", note: "Lunch" });
    s = run(s, { type: "REVIEW", now: NOW }, { type: "SEND_CONFIRMED" });
    s = reducer(s, { type: "SEND_FAILED", code: "op_underfunded", unknown: false, at: NOW });
    expect(s.pay.tray).toMatchObject({ kind: "failed", note: "Lunch" });
    expect(s.pay.note).toBe("Lunch");
    s = reducer(s, { type: "SEND_RETRY" });
    expect(s.pay.tray).toMatchObject({ kind: "sending", note: "Lunch" });
    s = reducer(s, sent);
    expect(s.pay.tray).toMatchObject({ kind: "receipt", note: "Lunch" });
  });

  it("stays with a payment that stopped because the test wallet could not be made", () => {
    let s = lookupDone(createInitialState(), found);
    s = reducer(s, { type: "NOTE_CHANGED", note: "Lunch" });
    s = run(s, { type: "REVIEW", now: NOW }, { type: "SEND_CONFIRMED" });
    s = run(s, guestReady[0]!, guestReady[1]!, { type: "GUEST_FAILED", at: NOW });
    expect(s.pay.tray).toMatchObject({ kind: "failed", code: "funding", note: "Lunch" });
  });

  it("is kept when the tray is cancelled or a digit changes", () => {
    let s = reducer(ready(), { type: "NOTE_CHANGED", note: "Lunch" });
    s = run(s, { type: "REVIEW", now: NOW }, { type: "TRAY_CLOSED" });
    expect(s.pay.note).toBe("Lunch");
    s = run(s, { type: "KEYPAD_BACKSPACE" }, { type: "KEYPAD_DIGIT", digit: "1" });
    expect(s.pay.note).toBe("Lunch");
    s = reducer(s, { type: "AMOUNT_CHANGED", amount: 5 });
    expect(s.pay.note).toBe("Lunch");
  });

  it("is cleared with the number", () => {
    const noted = reducer(ready(), { type: "NOTE_CHANGED", note: "Lunch" });
    expect(reducer(noted, { type: "KEYPAD_CLEAR" }).pay).toMatchObject({ national: "", note: "" });

    const none = lookupDone(
      reducer(createInitialState(), { type: "NOTE_CHANGED", note: "Lunch" }),
      {
        status: "none",
        path: "server",
      },
    );
    const outcome = reducer(none, { type: "REVIEW", now: NOW });
    expect(outcome.pay.note).toBe("Lunch");
    expect(reducer(outcome, { type: "DIFFERENT_NUMBER" }).pay).toMatchObject({
      national: "",
      note: "",
    });

    expect(reducer(noted, { type: "PAY_SAMPLE" }).pay.note).toBe("");
    expect(
      reducer(run(claimed(), { type: "NOTE_CHANGED", note: "Lunch" }), { type: "PAY_OWN" }).pay
        .note,
    ).toBe("");
    expect(reducer(noted, { type: "START_OVER" }).pay.note).toBe("");
  });

  it("arrives with a payment as plain, short, one-line text", () => {
    const arrive = (id: string, memo: string | null): Event => ({
      type: "PAYMENT_ARRIVED",
      payment: { id, hash: "h", from: PAYER, amount: "5.0000000", currency: "XLM", at: "", memo },
      via: "poll",
      href: "https://x/tx/h",
      at: NOW,
    });
    const s = run(
      claimed(),
      arrive("1", "Lunch, thanks"),
      arrive("2", null),
      arrive("3", "  two\nlines\u202e  "),
      arrive("4", "   "),
    );
    expect(s.incoming.items.map((p) => p.note)).toEqual([null, "two lines", null, "Lunch, thanks"]);
    expect(s.incoming.items[3]).not.toHaveProperty("memo");
  });
});

describe("activity", () => {
  const found = {
    status: "found",
    path: "server",
    e164: SAMPLE,
    record: record(NOW - 30 * DAY),
    destination: OWNER,
  } as const;
  const arrive = (id: string, amount: string, memo: string | null, at: number): Event => ({
    type: "PAYMENT_ARRIVED",
    payment: {
      id,
      hash: `h${id}`,
      from: PAYER,
      amount,
      currency: "XLM",
      at: new Date(at).toISOString(),
      memo,
    },
    via: "poll",
    href: `https://x/tx/h${id}`,
    at,
  });

  it("starts empty, and steps that are not results add nothing", () => {
    expect(createInitialState().activity).toEqual([]);
    const s = run(createInitialState(), { type: "TAKE_NUMBER" }, ...guestReady, {
      type: "CLAIM_WRITING",
    });
    expect(s.activity).toEqual([]);
    const failed = reducer(s, {
      type: "CLAIM_FAILED",
      reason: "unavailable",
      retryAfter: null,
      at: NOW,
    });
    expect(failed.activity).toEqual([]);
  });

  it("lists a linked number, money received with its note, and the unlink, newest first", () => {
    let s = run(claimed(), arrive("1", "5.0000000", "Lunch, thanks", NOW + 1000));
    s = run(s, arrive("2", "2.5000000", null, NOW + 2000));
    expect(s.activity).toEqual([
      {
        id: 3,
        at: NOW + 2000,
        kind: "received",
        amount: "2.5000000",
        currency: "XLM",
        note: null,
        href: "https://x/tx/h2",
      },
      {
        id: 2,
        at: NOW + 1000,
        kind: "received",
        amount: "5.0000000",
        currency: "XLM",
        note: "Lunch, thanks",
        href: "https://x/tx/h1",
      },
      // No page to link to: this link was not saved on Stellar.
      { id: 1, at: NOW, kind: "linked", number: OWN, href: null },
    ]);
    // The same payment seen again (stream and poll both report it) is listed once.
    expect(reducer(s, arrive("2", "2.5000000", null, NOW + 3000)).activity).toHaveLength(3);

    s = run(
      s,
      { type: "REVOKE_REQUESTED" },
      { type: "REVOKE_FAILED", reason: "failed", at: NOW + 4000 },
      { type: "REVOKE_RETRY" },
      { type: "REVOKE_SUCCEEDED", revokedAt: new Date(NOW + 5000).toISOString(), at: NOW + 5000 },
      { type: "READER_STARTED", id: "thisApp" },
      { type: "READER_RESULT", id: "thisApp", status: "not-found", at: NOW + 6000 },
    );
    expect(s.activity[0]).toEqual({
      id: 4,
      at: NOW + 5000,
      kind: "unlinked",
      number: OWN,
      href: null,
    });
    expect(s.activity).toHaveLength(4);
  });

  it("lists money sent with its note and its link", () => {
    let s = lookupDone(run(createInitialState(), ...guestReady), found);
    s = run(
      s,
      { type: "AMOUNT_CHANGED", amount: 5 },
      { type: "NOTE_CHANGED", note: " Lunch, thanks " },
      { type: "REVIEW", now: NOW },
      { type: "SEND_CONFIRMED" },
      { type: "SEND_SUCCEEDED", hash: "h".repeat(64), href: "https://x/tx/h", at: NOW },
    );
    expect(s.activity).toEqual([
      {
        id: 1,
        at: NOW,
        kind: "sent",
        amount: 5,
        currency: "XLM",
        number: SAMPLE,
        note: "Lunch, thanks",
        href: "https://x/tx/h",
      },
    ]);
  });

  it("an unconfirmed payment without a link is still listed", () => {
    let s = lookupDone(run(createInitialState(), ...guestReady), found);
    s = run(s, { type: "REVIEW", now: NOW }, { type: "SEND_CONFIRMED" });
    s = reducer(s, { type: "SEND_FAILED", code: "network", unknown: true, at: NOW });
    expect(s.activity).toEqual([
      {
        id: 1,
        at: NOW,
        kind: "unconfirmed",
        amount: 1,
        currency: "XLM",
        number: SAMPLE,
        note: null,
        href: null,
      },
    ]);
  });

  it("survives start over and a new number, and keeps at most 50 rows", () => {
    let s = run(claimed(), arrive("1", "1.0000000", null, NOW));
    const over = reducer(s, { type: "START_OVER" });
    expect(over.mine.kind).toBe("take");
    expect(over.activity).toBe(s.activity);
    // Ids keep counting, so rows never share one.
    const again = run(
      over,
      { type: "TAKE_NUMBER" },
      { type: "CLAIM_WRITING" },
      { type: "CLAIM_SUCCEEDED", number: OWN, record: record(NOW), at: NOW },
    );
    expect(again.activity.map((a) => a.id)).toEqual([3, 2, 1]);

    for (let i = 2; i <= 60; i++) s = reducer(s, arrive(String(i), "1.0000000", null, NOW + i));
    expect(s.activity).toHaveLength(50);
    expect(s.activity[0]).toMatchObject({ kind: "received", href: "https://x/tx/h60" });
    expect(new Set(s.activity.map((a) => a.id)).size).toBe(50);
  });

  it("looks the number up again when Pay is opened later, unless it has to wait", () => {
    let s = run(createInitialState(), { type: "TAB_CHANGED", tab: "pay" });
    const first = lookingSeq(s);
    s = lookupDone(s, found);

    // Elsewhere in the app nothing is looked up; back in Pay, the old answer is not trusted.
    s = reducer(s, { type: "TAB_CHANGED", tab: "activity" });
    expect(s.pay.lookup).toMatchObject({ status: "done", result: { status: "found" } });
    s = reducer(s, { type: "TAB_CHANGED", tab: "pay" });
    expect(s.pay.lookup).toMatchObject({ status: "looking", e164: SAMPLE });
    expect(lookingSeq(s)).toBeGreaterThan(first);
    expect(s.pay).toMatchObject({ prefill: "sample", tray: { kind: "closed" } });

    // Asked too often: the waiting time stays, and no new question is asked.
    s = lookupDone(s, { status: "rate_limited", retryAfter: 60 });
    s = reducer(s, { type: "TAB_CHANGED", tab: "mine" });
    s = reducer(s, { type: "TAB_CHANGED", tab: "pay" });
    expect(s.pay.lookup).toMatchObject({ status: "done", result: { status: "rate_limited" } });
  });

  it("is a tab of its own, locked like the others while a payment is being sent", () => {
    let s = reducer(createInitialState(), { type: "TAB_CHANGED", tab: "activity" });
    expect(s.tab).toBe("activity");
    expect(reducer(s, { type: "TAB_CHANGED", tab: "activity" })).toBe(s);
    s = lookupDone(run(s, ...guestReady, { type: "TAB_CHANGED", tab: "pay" }), found);
    s = run(s, { type: "REVIEW", now: NOW }, { type: "SEND_CONFIRMED" });
    expect(reducer(s, { type: "TAB_CHANGED", tab: "activity" })).toBe(s);
  });
});

describe("paying from your own wallet", () => {
  const found = {
    status: "found",
    path: "server",
    e164: SAMPLE,
    record: record(NOW - 30 * DAY),
    destination: OWNER,
  } as const;
  const VARIAL = { id: "varial", name: "Varial" };
  const RABET = { id: "rabet", name: "Rabet" };
  // A made-up address of the right shape: the state only carries it.
  const MINE = "GMINEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAOWN1";
  const connect: Event[] = [
    { type: "WALLET_SEARCH_STARTED" },
    { type: "WALLET_SEARCH_DONE", wallets: [VARIAL, RABET] },
    { type: "WALLET_ASK_STARTED", wallet: VARIAL },
    { type: "WALLET_CONNECTED", wallet: VARIAL, address: MINE, purpose: "pay" },
  ];
  /** The sample number looked up, with the person's wallet connected. No test wallet yet. */
  const connected = () => run(lookupDone(createInitialState(), found), ...connect);
  /** The payment is with the wallet, waiting for its answer. */
  const approving = () =>
    run(connected(), { type: "REVIEW", now: NOW }, { type: "SEND_CONFIRMED" });

  it("starts from our test wallet, with no wallet connected", () => {
    const s = createInitialState();
    expect(s.wallets).toEqual({
      source: "test",
      connected: null,
      search: { status: "idle" },
      ask: { status: "idle" },
    });
    // The person's own wallet cannot be chosen before one has given access.
    expect(reducer(s, { type: "SOURCE_CHOSEN", source: "own" })).toBe(s);
    expect(reducer(s, { type: "SOURCE_CHOSEN", source: "test" })).toBe(s);
  });

  it("lists the wallets a search found, and drops an answer nobody is waiting for", () => {
    const s0 = createInitialState();
    expect(reducer(s0, { type: "WALLET_SEARCH_DONE", wallets: [VARIAL] })).toBe(s0);
    expect(reducer(s0, { type: "WALLET_SEARCH_FAILED" })).toBe(s0);
    let s = reducer(s0, { type: "WALLET_SEARCH_STARTED" });
    expect(s.wallets.search).toEqual({ status: "looking" });
    s = reducer(s, { type: "WALLET_SEARCH_DONE", wallets: [] });
    expect(s.wallets.search).toEqual({ status: "done", wallets: [] }); // none found
    s = run(s, { type: "WALLET_SEARCH_STARTED" }, { type: "WALLET_SEARCH_FAILED" });
    expect(s.wallets.search).toEqual({ status: "failed" });
    s = run(
      s,
      { type: "WALLET_SEARCH_STARTED" },
      { type: "WALLET_SEARCH_DONE", wallets: [VARIAL, RABET] },
    );
    expect(s.wallets.search).toEqual({ status: "done", wallets: [VARIAL, RABET] });
  });

  it("pays from a wallet once it has given access, and keeps only its name and address", () => {
    let s = run(createInitialState(), connect[0]!, connect[1]!, connect[2]!);
    expect(s.wallets.ask).toEqual({ status: "asking", wallet: VARIAL });
    expect(s.wallets.source).toBe("test"); // nothing changes until the wallet answers
    s = reducer(s, connect[3]!);
    expect(s.wallets).toMatchObject({
      source: "own",
      connected: { id: "varial", name: "Varial", address: MINE },
      ask: { status: "idle" },
    });
    // Back to our test wallet and to the person's own again, without asking the wallet.
    s = reducer(s, { type: "SOURCE_CHOSEN", source: "test" });
    expect(s.wallets).toMatchObject({ source: "test", connected: { id: "varial" } });
    s = reducer(s, { type: "SOURCE_CHOSEN", source: "own" });
    expect(s.wallets.source).toBe("own");
  });

  it("a wallet that says no, or is left waiting, changes nothing", () => {
    const asking = run(createInitialState(), connect[0]!, connect[1]!, connect[2]!);
    let s = reducer(asking, { type: "WALLET_ASK_FAILED", wallet: VARIAL, reason: "cancelled" });
    expect(s.wallets).toMatchObject({
      source: "test",
      connected: null,
      ask: { status: "failed", wallet: VARIAL, reason: "cancelled" },
    });
    // Asking again clears the failure; leaving clears it too.
    expect(reducer(s, connect[2]!).wallets.ask).toEqual({ status: "asking", wallet: VARIAL });
    s = reducer(s, { type: "WALLET_ASK_LEFT" });
    expect(s.wallets.ask).toEqual({ status: "idle" });
    expect(reducer(s, { type: "WALLET_ASK_LEFT" })).toBe(s);

    // The person left while the wallet was deciding: its late answer is dropped.
    const left = reducer(asking, { type: "WALLET_ASK_LEFT" });
    expect(reducer(left, connect[3]!)).toBe(left);
    expect(reducer(left, { type: "WALLET_ASK_FAILED", wallet: VARIAL, reason: "failed" })).toBe(
      left,
    );
    // So is an answer from a wallet other than the one being asked.
    const other: Event = {
      type: "WALLET_CONNECTED",
      wallet: RABET,
      address: MINE,
      purpose: "pay",
    };
    expect(reducer(asking, other)).toBe(asking);
    expect(reducer(asking, { type: "WALLET_ASK_FAILED", wallet: RABET, reason: "no_answer" })).toBe(
      asking,
    );
  });

  it("the payment carries the wallet it is paid from, from confirm to the receipt", () => {
    let s = reducer(connected(), { type: "REVIEW", now: NOW });
    expect(s.pay.tray).toMatchObject({
      kind: "confirm",
      wallet: { name: "Varial", address: MINE },
    });
    // The wallet cannot be swapped under a payment that is being reviewed.
    expect(reducer(s, { type: "SOURCE_CHOSEN", source: "test" })).toBe(s);
    s = reducer(s, { type: "SEND_CONFIRMED" });
    // It waits for the wallet, whether or not our test wallet exists.
    expect(s.pay.tray).toMatchObject({
      kind: "sending",
      stage: "approve",
      wallet: { id: "varial" },
    });
    expect(reducer(s, { type: "TRAY_CLOSED" })).toBe(s);
    s = reducer(s, { type: "SEND_STAGE", stage: "signing" });
    expect(s.pay.tray).toMatchObject({ kind: "sending", stage: "signing" });
    expect(reducer(s, { type: "SEND_STAGE", stage: "signing" })).toBe(s);
    s = reducer(s, {
      type: "SEND_SUCCEEDED",
      hash: "h".repeat(64),
      href: "https://x/tx/h",
      at: NOW,
    });
    expect(s.pay.tray).toMatchObject({ kind: "receipt", wallet: { name: "Varial" } });
    expect(s.activity).toMatchObject([{ kind: "sent", amount: 1, number: SAMPLE }]);

    // From our test wallet the payment carries no wallet of the person's.
    const test = run(
      connected(),
      { type: "SOURCE_CHOSEN", source: "test" },
      { type: "REVIEW", now: NOW },
    );
    expect(test.pay.tray).toMatchObject({ kind: "confirm", wallet: null });
    expect(reducer(test, { type: "SEND_CONFIRMED" }).pay.tray).toMatchObject({ stage: "wallet" });
  });

  it("does not depend on our test wallet", () => {
    // Our test wallet failing to be made stops only payments that come from it.
    const s = approving();
    const failed = reducer(s, { type: "GUEST_FAILED", at: NOW });
    expect(failed.pay.tray).toBe(s.pay.tray);
    expect(failed.guest.phase).toBe("failed");
    // And it becoming ready does not move a payment that waits for the person's wallet.
    expect(run(s, ...guestReady).pay.tray).toMatchObject({ kind: "sending", stage: "approve" });
  });

  it("each way the wallet can stop a payment is kept, and nothing is listed as sent", () => {
    for (const reason of [
      "cancelled",
      "wrong_network",
      "other_account",
      "no_funds",
      "not_enough",
      "no_answer",
      "changed",
      "wallet_failed",
    ] as const) {
      const s = reducer(approving(), {
        type: "SEND_FAILED",
        code: reason,
        reason,
        unknown: false,
        at: NOW,
      });
      expect(s.pay.tray).toMatchObject({
        kind: "failed",
        reason,
        unknown: false,
        href: null,
        wallet: { id: "varial" },
      });
      expect(s.activity).toEqual([]);
      // Trying again asks the wallet again; it is never automatic.
      expect(reducer(s, { type: "SEND_RETRY" }).pay.tray).toMatchObject({
        kind: "sending",
        stage: "approve",
      });
    }
    // Without a reason it is the plain "did not go through".
    const plain = reducer(approving(), {
      type: "SEND_FAILED",
      code: "tx_bad_seq",
      unknown: false,
      at: NOW,
    });
    expect(plain.pay.tray).toMatchObject({ kind: "failed", reason: "refused" });
    // An answer that never came back keeps the link to the payment itself.
    const unsure = reducer(approving(), {
      type: "SEND_FAILED",
      code: "network",
      unknown: true,
      at: NOW,
      href: "https://x/tx/h",
    });
    expect(unsure.pay.tray).toMatchObject({
      kind: "failed",
      unknown: true,
      href: "https://x/tx/h",
    });
    expect(unsure.activity).toMatchObject([{ kind: "unconfirmed", href: "https://x/tx/h" }]);
  });

  it("the person can stop waiting for the wallet, but only until it has answered", () => {
    let s = reducer(approving(), { type: "SEND_STOPPED", at: NOW });
    expect(s.pay.tray).toMatchObject({
      kind: "failed",
      reason: "stopped",
      unknown: false,
      wallet: { id: "varial" },
    });
    expect(s.activity).toEqual([]);
    // Once the wallet's answer is on its way to the network there is no stopping it.
    s = reducer(approving(), { type: "SEND_STAGE", stage: "signing" });
    expect(reducer(s, { type: "SEND_STOPPED", at: NOW })).toBe(s);
    // A payment from our test wallet has no such step.
    const test = run(
      lookupDone(createInitialState(), found),
      { type: "REVIEW", now: NOW },
      { type: "SEND_CONFIRMED" },
    );
    expect(reducer(test, { type: "SEND_STOPPED", at: NOW })).toBe(test);
  });

  it("after the wallet could not pay, the same payment can be reviewed from our test wallet", () => {
    const failed = run(
      connected(),
      { type: "NOTE_CHANGED", note: "Lunch" },
      { type: "REVIEW", now: NOW },
      { type: "SEND_CONFIRMED" },
      { type: "SEND_FAILED", code: "no_funds", reason: "no_funds", unknown: false, at: NOW },
    );
    const s = reducer(failed, { type: "SEND_FROM_TEST", now: NOW });
    // Back at the confirm step: nothing is sent without a new hold.
    expect(s.pay.tray).toMatchObject({
      kind: "confirm",
      wallet: null,
      amount: 1,
      note: "Lunch",
      isNew: false,
      recipient: { e164: SAMPLE },
    });
    expect(s.wallets).toMatchObject({ source: "test", connected: { id: "varial" } });
    expect(reducer(s, { type: "SEND_CONFIRMED" }).pay.tray).toMatchObject({
      kind: "sending",
      stage: "wallet",
      wallet: null,
    });

    // Not for a payment that may have gone through, and not for one from our test wallet.
    const unsure = reducer(approving(), {
      type: "SEND_FAILED",
      code: "network",
      unknown: true,
      at: NOW,
    });
    expect(reducer(unsure, { type: "SEND_FROM_TEST", now: NOW })).toBe(unsure);
    const test = run(
      lookupDone(run(createInitialState(), ...guestReady), found),
      { type: "REVIEW", now: NOW },
      { type: "SEND_CONFIRMED" },
      { type: "SEND_FAILED", code: "tx_failed", unknown: false, at: NOW },
    );
    expect(reducer(test, { type: "SEND_FROM_TEST", now: NOW })).toBe(test);
  });

  it("“Pay it from our test wallet” pays from our test wallet, and start over forgets the wallet", () => {
    const s = run(claimed(), ...connect);
    expect(s.wallets.source).toBe("own");
    const own = reducer(s, { type: "PAY_OWN" });
    expect(own.wallets).toMatchObject({ source: "test", connected: { id: "varial" } });
    // The guide starting again leaves the choice alone.
    expect(reducer(s, { type: "TRAIL_RESTARTED" }).wallets).toBe(s.wallets);
    const over = reducer(s, { type: "START_OVER" });
    expect(over.wallets).toEqual(createInitialState().wallets);
    // A wallet that answers after that is not connected behind the person's back.
    const late = run(
      createInitialState(),
      connect[0]!,
      connect[1]!,
      connect[2]!,
      { type: "START_OVER" },
      connect[3]!,
    );
    expect(late.wallets).toEqual(createInitialState().wallets);
  });
});

describe("dollars", () => {
  const TERMS = { currencies: ["USDC", "XLM"], noteBytes: 64 } as const;
  const found = {
    status: "found",
    path: "server",
    e164: SAMPLE,
    record: record(NOW - 30 * DAY),
    destination: OWNER,
  } as const;
  const start = () => lookupDone(createInitialState(TERMS), found);
  const noDollars: Event[] = guestReady.map((event) =>
    event.type === "GUEST_READY" ? { ...event, dollars: false } : event,
  );
  const VARIAL = { id: "varial", name: "Varial" };
  const connect: Event[] = [
    { type: "WALLET_ASK_STARTED", wallet: VARIAL },
    { type: "WALLET_CONNECTED", wallet: VARIAL, address: OWNER, purpose: "pay" },
  ];

  it("are what a payment starts in when the build can send them, and XLM otherwise", () => {
    expect(createInitialState(TERMS).pay.currency).toBe("USDC");
    const plain = createInitialState();
    expect(plain.pay.currency).toBe("XLM");
    expect(currenciesNow(plain)).toEqual(["XLM"]);
    expect(reducer(plain, { type: "CURRENCY_CHOSEN", currency: "USDC" })).toBe(plain);
  });

  it("can be changed to XLM and back, and the choice stays for the next payment", () => {
    let s = reducer(start(), { type: "CURRENCY_CHOSEN", currency: "XLM" });
    expect(s.pay).toMatchObject({ currency: "XLM", amount: 1 });
    expect(reducer(s, { type: "PAY_SAMPLE" }).pay.currency).toBe("XLM");
    s = reducer(s, { type: "CURRENCY_CHOSEN", currency: "USDC" });
    s = run(s, { type: "AMOUNT_CHANGED", amount: 5 }, { type: "REVIEW", now: NOW });
    expect(s.pay.tray).toMatchObject({ kind: "confirm", amount: 5, currency: "USDC" });
    // Not while a payment is being reviewed.
    expect(reducer(s, { type: "CURRENCY_CHOSEN", currency: "XLM" })).toBe(s);
    // Starting over keeps what the build can do.
    const over = reducer(reducer(s, { type: "TRAY_CLOSED" }), { type: "START_OVER" });
    expect(over.terms).toBe(TERMS);
    expect(over.pay.currency).toBe("USDC");
  });

  it("a longer note fits a payment through the pay contract", () => {
    const note = "x".repeat(80);
    expect(reducer(start(), { type: "NOTE_CHANGED", note }).pay.note).toHaveLength(64);
    expect(reducer(createInitialState(), { type: "NOTE_CHANGED", note }).pay.note).toHaveLength(28);
  });

  it("a test wallet that got no dollars stops the payment, and offers the same one in XLM", () => {
    let s = run(
      start(),
      { type: "AMOUNT_CHANGED", amount: 7 },
      { type: "NOTE_CHANGED", note: "Rent" },
      { type: "REVIEW", now: NOW },
      { type: "SEND_CONFIRMED" },
    );
    expect(s.pay.tray).toMatchObject({ kind: "sending", stage: "wallet", currency: "USDC" });
    s = run(s, ...noDollars);
    expect(s.pay.tray).toMatchObject({ kind: "failed", reason: "no_dollars", unknown: false });
    expect(s.activity).toEqual([]);
    expect(currenciesNow(s)).toEqual(["XLM"]);
    expect(s.pay.currency).toBe("XLM");

    s = reducer(s, { type: "SEND_IN_XLM" });
    // Back to the confirm step: nothing is sent without a new hold.
    expect(s.pay.tray).toMatchObject({
      kind: "confirm",
      currency: "XLM",
      amount: 7,
      note: "Rent",
      wallet: null,
    });
    expect(reducer(s, { type: "SEND_CONFIRMED" }).pay.tray).toMatchObject({ stage: "signing" });
    // The person's own wallet may have dollars all the same.
    const own = run({ ...s, pay: { ...s.pay, tray: { kind: "closed" } } }, ...connect);
    expect(currenciesNow(own)).toEqual(["USDC", "XLM"]);
  });

  it("are added up apart from XLM", () => {
    const arrive = (id: string, amount: string, currency: "USDC" | "XLM"): Event => ({
      type: "PAYMENT_ARRIVED",
      payment: { id, hash: "h", from: PAYER, amount, currency, at: "", memo: null },
      via: "poll",
      href: "https://x/tx/h",
      at: NOW,
    });
    let s = run(
      createInitialState(TERMS),
      { type: "TAKE_NUMBER" },
      ...guestReady,
      { type: "CLAIM_WRITING" },
      { type: "CLAIM_SUCCEEDED", number: OWN, record: record(NOW), at: NOW },
    );
    expect(incomingTotals(s)).toEqual([{ currency: "USDC", amount: 0 }]);
    s = reducer(s, arrive("1", "2.0000000", "XLM"));
    expect(incomingTotals(s)).toEqual([{ currency: "XLM", amount: 2 }]);
    s = run(s, arrive("2", "1.5000000", "USDC"), arrive("3", "3.0000000", "USDC"));
    expect(incomingTotals(s)).toEqual([
      { currency: "USDC", amount: 4.5 },
      { currency: "XLM", amount: 2 },
    ]);
    expect(s.activity[0]).toMatchObject({
      kind: "received",
      amount: "3.0000000",
      currency: "USDC",
    });
  });
});

describe("incoming payments", () => {
  it("ignores arrivals with no claim, and tracks the watcher status", () => {
    const s0 = createInitialState();
    const ev: Event = {
      type: "PAYMENT_ARRIVED",
      payment: {
        id: "x",
        hash: "h",
        from: PAYER,
        amount: "2.5",
        currency: "XLM",
        at: "",
        memo: null,
      },
      via: "stream",
      href: "",
      at: NOW,
    };
    expect(reducer(s0, ev)).toBe(s0);
    let s = run(claimed(), { type: "WATCHER_STATUS", status: "offline" });
    expect(s.incoming.watcher).toBe("offline");
    s = reducer(s, { ...ev, via: "poll" });
    expect(s.incoming.watcher).toBe("polling");
    expect(total(s)).toBe(2.5);
  });
});

describe("privacy", () => {
  it("state holds public keys only: no secret seed anywhere", () => {
    const s = claimed();
    expect(JSON.stringify(s)).not.toMatch(/S[A-Z2-7]{55}/);
  });
});
