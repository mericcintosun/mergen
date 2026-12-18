import { describe, expect, it } from "vitest";
import {
  FRIEND,
  NOW,
  OWN,
  OWN_TYPED,
  entryE164,
  foundInfo,
  linkedState,
  lookedUp,
  run,
  unlinkedState,
} from "../test-kit";
import {
  SAMPLE_E164,
  canReview,
  createInitialState,
  type Event,
  type LookupResult,
  type State,
} from ".";

const pay = run(createInitialState(), { type: "TAB_CHANGED", tab: "pay" });
/** Pay with nothing typed yet. */
const empty = run(pay, { type: "KEYPAD_CLEAR" });
const keysOf = (text: string): Event[] =>
  [...text].map((digit) => ({ type: "KEYPAD_DIGIT", digit }) as const);
const typed = (text: string, from: State = empty) => run(from, ...keysOf(text));

describe("typing a number", () => {
  it("starts on the sample number and looks it up", () => {
    expect(entryE164(pay)).toBe(SAMPLE_E164);
    expect(pay.pay).toMatchObject({ prefill: "sample", lookup: { status: "looking" } });
  });

  it("replaces a number that was filled in with the first key, and adds the next ones", () => {
    const state = typed("77", pay);
    expect(state.pay).toMatchObject({ national: "77", prefill: null });
    expect(state.pay.lookup).toEqual({ status: "incomplete" });
  });

  it("edits a number that was filled in with the delete key", () => {
    const state = run(pay, { type: "KEYPAD_BACKSPACE" });
    expect(state.pay).toMatchObject({ national: "770090010", prefill: null });
    expect(run(empty, { type: "KEYPAD_BACKSPACE" })).toBe(empty);
  });

  it("looks a number up once it is complete, and again when it changes", () => {
    const whole = typed(OWN_TYPED);
    expect(whole.pay.lookup).toEqual({ status: "looking", e164: OWN, seq: whole.pay.seq });
    const shorter = run(whole, { type: "KEYPAD_BACKSPACE" });
    expect(shorter.pay.lookup).toEqual({ status: "incomplete" });
    expect(typed("4", shorter).pay.seq).toBeGreaterThan(whole.pay.seq);
  });

  it("takes a number with its zero in front, and one with its country", () => {
    expect(entryE164(typed(`0${OWN_TYPED}`))).toBe(OWN);
    const turkish = typed("+90", typed(""));
    expect(turkish.pay.country).toBe("TR");
    expect(typed("0090").pay.country).toBe("TR");
    expect(entryE164(typed(`+44${OWN_TYPED}`))).toBe(OWN);
  });

  it("stops at the longest number there can be", () => {
    const state = typed("1".repeat(30));
    expect(state.pay.national.length).toBeLessThan(20);
    expect(typed("1", state)).toBe(state);
  });

  it("takes a pasted number with its country, and only its digits", () => {
    const state = run(empty, { type: "ENTRY_PASTED", country: "GB", national: "7700 900-214" });
    expect(state.pay).toMatchObject({ national: OWN_TYPED, prefill: null });
    expect(entryE164(state)).toBe(OWN);
  });

  it("keeps typed digits when the country changes, and drops a number that was filled in", () => {
    const moved = run(typed("53"), { type: "COUNTRY_CHANGED", country: "TR" });
    expect(moved.pay).toMatchObject({ country: "TR", national: "53" });
    expect(run(pay, { type: "COUNTRY_CHANGED", country: "TR" }).pay.national).toBe("");
    // "+3" was going to name a country itself.
    expect(run(typed("+3"), { type: "COUNTRY_CHANGED", country: "TR" }).pay.national).toBe("");
    expect(run(moved, { type: "COUNTRY_CHANGED", country: "TR" })).toBe(moved);
  });

  it("is locked while a tray is open", () => {
    const open = run(lookedUp(linkedState()), { type: "REVIEW", now: NOW });
    const keys: Event[] = [
      ...keysOf("7"),
      { type: "KEYPAD_BACKSPACE" },
      { type: "KEYPAD_CLEAR" },
      { type: "ENTRY_PASTED", country: "GB", national: "7700900777" },
      { type: "COUNTRY_CHANGED", country: "TR" },
      { type: "AMOUNT_CHANGED", amount: 50 },
      { type: "NOTE_CHANGED", note: "x" },
      { type: "CURRENCY_CHOSEN", currency: "XLM" },
    ];
    for (const key of keys) expect(run(open, key)).toBe(open);
  });
});

describe("the answer of a look-up", () => {
  it("counts only for the number that is on the screen", () => {
    const first = typed(OWN_TYPED);
    const { seq } = first.pay;
    const second = run(first, { type: "ENTRY_PASTED", country: "GB", national: "7700900777" });
    expect(run(second, { type: "LOOKUP_RESULT", seq, result: foundInfo(), at: NOW })).toBe(second);
  });

  it("says who it is for, and opens the way to the confirm step", () => {
    expect(canReview(typed(OWN_TYPED))).toBe(false);
    const state = lookedUp(pay);
    expect(state.pay.lookup).toMatchObject({ status: "done", e164: OWN, result: foundInfo() });
    expect(canReview(state)).toBe(true);
    expect(canReview(lookedUp(pay, { status: "none", path: "blind" }))).toBe(true);
    expect(canReview(lookedUp(pay, { status: "invalid", path: "blind" }))).toBe(false);
    expect(canReview(run(state, { type: "REVIEW", now: NOW }))).toBe(false);
  });

  it("keeps the way it was looked up, so that the screen can say what was sent", () => {
    const server = { ...foundInfo(), path: "server" } as LookupResult;
    expect(lookedUp(pay, server).pay.lookup).toMatchObject({ result: { path: "server" } });
  });

  it("can be asked for again", () => {
    const failed = lookedUp(pay, { status: "unavailable" });
    const again = run(failed, { type: "LOOKUP_RETRY" });
    expect(again.pay.lookup).toMatchObject({ status: "looking", e164: OWN });
    expect(again.pay.seq).toBeGreaterThan(failed.pay.seq);
  });

  it("is asked for again on every visit to Pay, because it may be out of date", () => {
    const left = run(lookedUp(pay), { type: "TAB_CHANGED", tab: "mine" });
    expect(left.pay.lookup.status).toBe("done");
    const back = run(left, { type: "TAB_CHANGED", tab: "pay" });
    expect(back.pay.lookup).toMatchObject({ status: "looking", e164: OWN });
    // Pressing the tab one is on asks nothing.
    const there = lookedUp(pay);
    expect(run(there, { type: "TAB_CHANGED", tab: "pay" })).toBe(there);
  });

  it("keeps its waiting time after too many tries, whatever tab is opened", () => {
    const limited = lookedUp(pay, { status: "rate_limited", retryAfter: 60 });
    const back = run(
      limited,
      { type: "TAB_CHANGED", tab: "mine" },
      { type: "TAB_CHANGED", tab: "pay" },
    );
    expect(back.pay.lookup).toEqual(limited.pay.lookup);
    expect(back.pay.lookup).toMatchObject({ retryUntil: NOW + 60_000 });
  });
});

describe("where the number comes from", () => {
  it("fills in the person's own number and pays it from our test wallet", () => {
    const own = run(linkedState({ kind: "passkey", address: "G" }), { type: "PAY_OWN" });
    expect(own.tab).toBe("pay");
    expect(entryE164(own)).toBe(OWN);
    expect(own.pay.prefill).toBe("own");
    expect(own.wallets.source).toBe("test");
    const again = run(unlinkedState(), { type: "PAY_AGAIN" });
    expect(entryE164(again)).toBe(OWN);
    // Without a number there is nothing to fill in.
    expect(run(pay, { type: "PAY_OWN" })).toBe(pay);
  });

  it("goes back to the sample number when asked", () => {
    const state = run(typed("7700900777"), { type: "PAY_SAMPLE" });
    expect(entryE164(state)).toBe(SAMPLE_E164);
    expect(state.pay.prefill).toBe("sample");
  });

  it("starts with an empty field for a different number", () => {
    const open = run(lookedUp(pay, { status: "expired", path: "blind", expiredAt: "x" }), {
      type: "REVIEW",
      now: NOW,
    });
    const state = run(open, { type: "DIFFERENT_NUMBER" });
    expect(state.pay).toMatchObject({ national: "", country: "GB", tray: { kind: "closed" } });
    expect(entryE164(run(state, ...keysOf("7700900777")))).toBe(FRIEND);
  });
});

describe("the amount and the note", () => {
  it("keeps the amount to whole dollars from 1 to 100", () => {
    const amount = (value: number) =>
      run(pay, { type: "AMOUNT_CHANGED", amount: value }).pay.amount;
    expect([0, -3, 1, 2.6, 100, 101, Number.NaN].map(amount)).toEqual([1, 1, 1, 3, 100, 100, 1]);
  });

  it("never lets a note grow over what a payment can carry, and cuts between letters", () => {
    const note = (text: string) => run(pay, { type: "NOTE_CHANGED", note: text }).pay.note;
    const bytes = (text: string) => new TextEncoder().encode(text).length;
    expect(note("Lunch")).toBe("Lunch");
    expect(bytes(note("a".repeat(200)))).toBe(64);
    expect(note("ğ".repeat(50))).toBe("ğ".repeat(32));
  });

  it("clears the note with the number it was written for", () => {
    const noted = run(pay, { type: "NOTE_CHANGED", note: "Lunch" });
    expect(run(noted, { type: "KEYPAD_CLEAR" }).pay.note).toBe("");
    expect(run(noted, { type: "DIFFERENT_NUMBER" }).pay.note).toBe("");
    // Fixing a digit, the country or a paste is still the same payment.
    expect(run(noted, { type: "KEYPAD_BACKSPACE" }).pay.note).toBe("Lunch");
    expect(run(noted, { type: "COUNTRY_CHANGED", country: "TR" }).pay.note).toBe("Lunch");
    expect(run(noted, { type: "TAB_CHANGED", tab: "mine" }).pay.note).toBe("Lunch");
  });
});
