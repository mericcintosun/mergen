import { describe, expect, it } from "vitest";
import {
  DAY,
  NOW,
  OWN,
  PASSKEY,
  THEIRS,
  addressOf,
  foundInfo,
  hashOf,
  iso,
  linkedState,
  lookedUp,
  payingFromTheirs,
  recordInfo,
  run,
  trayOf,
  txHref,
} from "../test-kit";
import { createInitialState, currenciesNow, familiarity, payerOf, type Event, type State } from ".";

const RATES: Event = { type: "RATES_READ", rates: { at: iso(NOW), dollarsPer: { XLM: 0.1 } } };
const REVIEW: Event = { type: "REVIEW", now: NOW };
const CONFIRM: Event = { type: "SEND_CONFIRMED" };
const SENT: Event = { type: "SEND_SUCCEEDED", hash: hashOf("a"), href: txHref("a"), at: NOW };
const failed = (over: Partial<Extract<Event, { type: "SEND_FAILED" }>> = {}): Event => ({
  type: "SEND_FAILED",
  code: "x",
  unknown: false,
  at: NOW,
  ...over,
});

/** Test wallets ready, OWN linked and looked up, a live rate. */
const ready = run(lookedUp(linkedState()), RATES);
const confirming = run(ready, REVIEW);
const sending = run(confirming, CONFIRM);

describe("the confirm step", () => {
  it("says who gets what, from which wallet and with which words", () => {
    const state = run(
      ready,
      { type: "AMOUNT_CHANGED", amount: 5 },
      { type: "NOTE_CHANGED", note: "  Lunch " },
      REVIEW,
    );
    expect(state.pay.tray).toEqual({
      kind: "confirm",
      sure: true,
      recipient: {
        e164: OWN,
        record: recordInfo(),
        destination: addressOf("owner"),
        path: "blind",
      },
      money: { dollars: 5, currency: "USDC", amount: "5" },
      note: "Lunch",
      isNew: false,
      familiar: "first",
      from: { kind: "test" },
    });
  });

  it("carries no note when there are no words in it", () => {
    for (const note of ["", "   "]) {
      const state = run(ready, { type: "NOTE_CHANGED", note }, REVIEW);
      expect(trayOf(state, "confirm").note).toBeNull();
    }
  });

  it("works XLM out from the live rate, and keeps what was typed", () => {
    const state = run(
      ready,
      { type: "AMOUNT_CHANGED", amount: 5 },
      { type: "CURRENCY_CHOSEN", currency: "XLM" },
      REVIEW,
    );
    expect(trayOf(state, "confirm").money).toEqual({
      dollars: 5,
      currency: "XLM",
      amount: "50.00",
    });
  });

  it("says when the number came to this wallet less than seven days ago", () => {
    const since = (age: number) =>
      trayOf(
        run(lookedUp(linkedState(), foundInfo({ ownerSince: iso(NOW - age) })), REVIEW),
        "confirm",
      ).isNew;
    expect(since(DAY)).toBe(true);
    expect(since(7 * DAY - 1)).toBe(true);
    expect(since(7 * DAY)).toBe(false);
  });

  it("needs an answer to the look-up, and a number that can exist", () => {
    const looking = run(linkedState(), { type: "PAY_OWN" });
    expect(run(looking, REVIEW)).toBe(looking);
    const invalid = lookedUp(linkedState(), { status: "invalid", path: "blind" });
    expect(run(invalid, REVIEW)).toBe(invalid);
  });

  it("can be left without sending anything, and nothing is sent without it", () => {
    expect(run(confirming, { type: "TRAY_CLOSED" }).pay.tray).toEqual({ kind: "closed" });
    expect(run(ready, CONFIRM)).toBe(ready);
    expect(run(ready, SENT)).toBe(ready);
  });
});

describe("who has the number now", () => {
  const { identifier } = recordInfo();
  const known = (mark: number, owner: string): State => ({
    ...createInitialState(),
    people: { [identifier]: { mark, owner } },
  });

  it("tells somebody new from somebody paid before, in the same wallet or another", () => {
    const now = recordInfo({ mark: 5, owner: "wallet" });
    expect(familiarity(createInitialState(), now)).toBe("first");
    expect(familiarity(known(5, "wallet"), now)).toBe("same");
    expect(familiarity(known(5, "another wallet"), now)).toBe("moved");
    expect(familiarity(known(6, "wallet"), now)).toBe("someone-else");
  });

  it("remembers who was paid, and only once the payment went through", () => {
    expect(sending.people).toEqual({});
    expect(run(sending, failed({ unknown: true })).people).toEqual({});
    const paid = run(sending, SENT);
    expect(paid.people).toEqual({ [identifier]: { mark: 40_217, owner: addressOf("owner") } });
  });

  it("does not stand in the way of the same person in a new wallet", () => {
    const paid = run(sending, SENT, { type: "TRAY_CLOSED" });
    const moved = run(lookedUp(paid, foundInfo({ owner: addressOf("stranger") })), REVIEW);
    expect(trayOf(moved, "confirm")).toMatchObject({ familiar: "moved", sure: true });
    expect(run(moved, CONFIRM).pay.tray.kind).toBe("sending");
  });

  it("sends nothing to somebody else before the payer says it is right", () => {
    const paid = run(sending, SENT, { type: "TRAY_CLOSED" });
    const other = run(lookedUp(paid, foundInfo({ mark: 1 })), REVIEW);
    expect(trayOf(other, "confirm")).toMatchObject({ familiar: "someone-else", sure: false });
    expect(run(other, CONFIRM)).toBe(other);
    const sure = run(other, { type: "PERSON_CONFIRMED" });
    expect(trayOf(sure, "confirm")).toMatchObject({ familiar: "someone-else", sure: true });
    const sent = run(sure, CONFIRM, SENT);
    expect(sent.people[identifier]?.mark).toBe(1);
  });

  it("asks again each time the payment changes", () => {
    const person = foundInfo({ mark: 1, owner: addressOf("stranger") });
    const people = { [identifier]: { mark: 2, owner: "x" } };
    const base = payingFromTheirs({ ...run(lookedUp(linkedState(), person), RATES), people });
    const stopped = run(
      base,
      REVIEW,
      { type: "PERSON_CONFIRMED" },
      CONFIRM,
      failed({ reason: "not_enough" }),
    );
    const again = run(stopped, { type: "SEND_FROM_TEST", now: NOW });
    expect(trayOf(again, "confirm")).toMatchObject({ familiar: "someone-else", sure: false });
    const inXlm = run(run(stopped, { type: "SEND_IN_XLM" }), CONFIRM);
    expect(inXlm.pay.tray.kind).toBe("confirm");
  });
});

describe("what a payment can be in", () => {
  it("is dollars, and XLM only while there is a rate for it", () => {
    const state = createInitialState();
    expect(currenciesNow(state)).toEqual(["USDC"]);
    expect(run(state, { type: "CURRENCY_CHOSEN", currency: "XLM" })).toBe(state);
    const rated = run(state, RATES);
    expect(currenciesNow(rated)).toEqual(["USDC", "XLM"]);
    expect(run(rated, { type: "CURRENCY_CHOSEN", currency: "XLM" }).pay.currency).toBe("XLM");
  });

  it("falls back to XLM when our test wallet got no dollars", () => {
    const state = run(createInitialState(), RATES, {
      type: "GUEST_READY",
      owner: "o",
      payer: "p",
      dollars: false,
    });
    expect(currenciesNow(state)).toEqual(["XLM"]);
    expect(state.pay.currency).toBe("XLM");
    // The person's own wallet may have some.
    expect(currenciesNow(payingFromTheirs(state))).toEqual(["USDC", "XLM"]);
  });

  it("stops a payment in dollars that waited for a wallet without any", () => {
    const early = run(lookedUp(createInitialState()), RATES, REVIEW, CONFIRM);
    const state = run(early, { type: "GUEST_READY", owner: "o", payer: "p", dollars: false });
    expect(trayOf(state, "failed")).toMatchObject({ reason: "no_dollars", unknown: false });
    expect(trayOf(run(state, { type: "SEND_IN_XLM" }), "confirm").money.currency).toBe("XLM");
  });

  it("goes back to dollars when the rate for XLM is gone", () => {
    const inXlm = run(ready, { type: "CURRENCY_CHOSEN", currency: "XLM" });
    const state = run(inXlm, { type: "RATES_READ", rates: { at: iso(NOW), dollarsPer: {} } });
    expect(state.pay.currency).toBe("USDC");
  });
});

describe("which wallet pays", () => {
  it("is the chosen one while it is there, and ours otherwise", () => {
    const state = createInitialState();
    expect(payerOf(state)).toEqual({ kind: "test" });
    expect(payerOf(linkedState(PASSKEY))).toEqual(PASSKEY);
    expect(payerOf(payingFromTheirs(state))).toEqual(THEIRS);
    const gone = { ...state, wallets: { ...state.wallets, source: "own" as const } };
    expect(payerOf(gone)).toEqual({ kind: "test" });
  });
});
