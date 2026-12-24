import { describe, expect, it } from "vitest";
import {
  FRIEND,
  NOW,
  OWN,
  PASSKEY,
  addressOf,
  foundInfo,
  hashOf,
  iso,
  linkedState,
  lookedUp,
  run,
  standingOrder,
  trayOf,
  txHref,
  unlinkedState,
} from "../test-kit";
import { createInitialState, type Event, type LookupResult, type State } from ".";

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

/** The same, with the wallet that opens with a passkey paying. */
const fromPasskey = run(
  lookedUp(linkedState(PASSKEY), foundInfo({ owner: addressOf("stranger") }, FRIEND), "7700900777"),
  RATES,
  REVIEW,
  CONFIRM,
);

describe("the wallet that a payment comes from", () => {
  it("is ours for the person's own number, and their own again for the next one", () => {
    const own = run(linkedState(PASSKEY), { type: "PAY_OWN" });
    expect(own.wallets.source).toBe("test");
    for (const next of [
      { type: "KEYPAD_DIGIT", digit: "7" },
      { type: "KEYPAD_CLEAR" },
      { type: "ENTRY_PASTED", country: "GB", national: "7700900777" },
    ] satisfies Event[]) {
      expect(run(own, next).wallets.source).toBe("passkey");
    }
    // Looking once more is still about the same number.
    expect(run(own, { type: "LOOKUP_RETRY" }).wallets.source).toBe("test");
  });

  it("stays the one that the person chose", () => {
    const chosen = run(
      linkedState(PASSKEY),
      { type: "TAB_CHANGED", tab: "pay" },
      { type: "KEYPAD_CLEAR" },
      { type: "SOURCE_CHOSEN", source: "test" },
      { type: "KEYPAD_DIGIT", digit: "7" },
    );
    expect(chosen.wallets.source).toBe("test");
    // Somebody without a wallet of their own goes on with ours.
    const none = run(linkedState(), { type: "PAY_OWN" }, { type: "KEYPAD_DIGIT", digit: "7" });
    expect(none.wallets.source).toBe("test");
  });
});

describe("sending", () => {
  it("waits for our test wallet when it is still being made", () => {
    const early = run(lookedUp(createInitialState()), REVIEW, CONFIRM);
    expect(trayOf(early, "sending").stage).toBe("wallet");
    const made = run(early, { type: "GUEST_READY", owner: "o", payer: "p", dollars: true });
    expect(trayOf(made, "sending").stage).toBe("signing");
    const broken = run(early, { type: "GUEST_FAILED", at: NOW });
    expect(trayOf(broken, "failed")).toMatchObject({ reason: "refused", unknown: false });
  });

  it("waits for the person's wallet to approve, whatever happens to ours", () => {
    expect(trayOf(fromPasskey, "sending")).toMatchObject({ stage: "approve", from: PASSKEY });
    const state = run(fromPasskey, { type: "GUEST_FAILED", at: NOW });
    expect(state.pay.tray).toBe(fromPasskey.pay.tray);
  });

  it("cannot be closed, covered or changed", () => {
    const presses: Event[] = [
      { type: "TRAY_CLOSED" },
      { type: "DIFFERENT_NUMBER" },
      { type: "LOOKUP_RETRY" },
      { type: "PAY_OWN" },
      { type: "PAY_SAMPLE" },
      { type: "TAB_CHANGED", tab: "mine" },
      { type: "SOURCE_CHOSEN", source: "passkey" },
      CONFIRM,
      REVIEW,
    ];
    for (const press of presses) expect(run(fromPasskey, press)).toBe(fromPasskey);
  });

  it("can be stopped until the person's wallet has answered", () => {
    const stopped = run(fromPasskey, { type: "SEND_STOPPED", at: NOW });
    expect(trayOf(stopped, "failed")).toMatchObject({ reason: "stopped", unknown: false });
    expect(stopped.activity).toBe(fromPasskey.activity);
    const signed = run(fromPasskey, { type: "SEND_STAGE", stage: "signing" });
    expect(run(signed, { type: "SEND_STOPPED", at: NOW })).toBe(signed);
  });

  it("ends with a receipt, one line in Activity and an empty note", () => {
    // The number leads to a friend's wallet.
    const friends = foundInfo({ owner: addressOf("stranger") });
    const ready = run(lookedUp(linkedState(), friends), RATES);
    const state = run(ready, { type: "NOTE_CHANGED", note: "Lunch" }, REVIEW, CONFIRM, SENT);
    expect(trayOf(state, "receipt")).toMatchObject({
      hash: hashOf("a"),
      href: txHref("a"),
      note: "Lunch",
      repeat: "idle",
      money: { dollars: 1, currency: "USDC", amount: "1" },
    });
    expect(state.pay.note).toBe("");
    expect(state.activity[0]).toEqual({
      id: ready.nextId,
      at: NOW,
      kind: "sent",
      money: { dollars: 1, currency: "USDC", amount: "1" },
      number: OWN,
      note: "Lunch",
      href: txHref("a"),
    });
  });

  it("leaves no line when the person paid their own number to see it: the money that arrives is one", () => {
    const own = run(sending, SENT);
    expect(trayOf(own, "receipt").recipient.e164).toBe(OWN);
    expect(own.activity).toEqual(ready.activity);
    // From a wallet of their own it is money that left it.
    const moved = run(lookedUp(linkedState(PASSKEY)), RATES, REVIEW, CONFIRM, SENT);
    expect(trayOf(moved, "receipt").from).toEqual(PASSKEY);
    expect(moved.activity[0]).toMatchObject({ kind: "sent", number: OWN });
  });

  it("goes with its tray when the person goes back, and not while it is on its way", () => {
    const back = run(confirming, { type: "TAB_CHANGED", tab: "mine" });
    expect(back).toMatchObject({ tab: "mine", pay: { tray: { kind: "closed" } } });
    expect(run(sending, { type: "TAB_CHANGED", tab: "mine" })).toBe(sending);
  });
});

describe("a payment that did not go out", () => {
  it("keeps everything for another try, and leaves no line in Activity", () => {
    const state = run(sending, failed({ reason: "no_line", code: "no_line" }));
    expect(trayOf(state, "failed")).toMatchObject({
      reason: "no_line",
      unknown: false,
      href: null,
      recipient: { e164: OWN },
    });
    expect(state.activity).toBe(sending.activity);
  });

  it("keeps the note, so that trying again sends the same words", () => {
    const noted = run(
      ready,
      { type: "NOTE_CHANGED", note: "Lunch" },
      REVIEW,
      CONFIRM,
      failed({ reason: "cancelled" }),
    );
    expect(noted.pay.note).toBe("Lunch");
    expect(trayOf(run(noted, { type: "SEND_RETRY" }), "sending").note).toBe("Lunch");
    expect(run(noted, { type: "TRAY_CLOSED" }).pay.note).toBe("Lunch");
  });

  it("is sent again only when the person says so", () => {
    const state = run(sending, failed());
    expect(run(state, CONFIRM)).toBe(state);
    expect(run(state, { type: "SEND_STAGE", stage: "signing" })).toBe(state);
    expect(run(state, { type: "SEND_RETRY" }).pay.tray).toMatchObject({
      kind: "sending",
      stage: "signing",
      recipient: { e164: OWN },
    });
  });

  it("is not called unsent when nobody knows how it ended", () => {
    const state = run(sending, failed({ unknown: true, href: txHref("b") }));
    expect(trayOf(state, "failed")).toMatchObject({ unknown: true, href: txHref("b") });
    expect(state.activity[0]).toMatchObject({
      kind: "unconfirmed",
      number: OWN,
      href: txHref("b"),
      money: { dollars: 1 },
    });
    // Neither of the two other ways to pay may be offered: the money may have left.
    expect(run(state, { type: "SEND_IN_XLM" })).toBe(state);
    const own = run(fromPasskey, failed({ unknown: true }));
    expect(run(own, { type: "SEND_FROM_TEST", now: NOW })).toBe(own);
  });

  it("can be made from our test wallet instead, after another yes", () => {
    const state = run(fromPasskey, failed({ reason: "not_enough" }), {
      type: "SEND_FROM_TEST",
      now: NOW,
    });
    expect(trayOf(state, "confirm")).toMatchObject({
      from: { kind: "test" },
      money: { dollars: 1, currency: "USDC" },
      recipient: { e164: FRIEND },
    });
    expect(state.wallets.source).toBe("test");
    // Ours could not pay either: there is nothing else to offer.
    const ours = run(sending, failed());
    expect(run(ours, { type: "SEND_FROM_TEST", now: NOW })).toBe(ours);
  });

  it("is made in XLM when our test wallet has no dollars to send", () => {
    const broke: State = { ...fromPasskey, guest: { ...fromPasskey.guest, dollars: false } };
    const state = run(broke, failed({ reason: "not_enough" }), {
      type: "SEND_FROM_TEST",
      now: NOW,
    });
    expect(trayOf(state, "confirm").money).toEqual({
      dollars: 1,
      currency: "XLM",
      amount: "10.00",
    });
  });

  it("can be made in XLM after dollars did not work, after another yes", () => {
    const state = run(sending, failed({ reason: "no_line" }), { type: "SEND_IN_XLM" });
    expect(trayOf(state, "confirm").money).toEqual({
      dollars: 1,
      currency: "XLM",
      amount: "10.00",
    });
    expect(state.pay.currency).toBe("XLM");
    const inXlm = run(state, CONFIRM, failed());
    expect(run(inXlm, { type: "SEND_IN_XLM" })).toBe(inXlm);
  });
});

describe("a number that nobody can be paid with", () => {
  const review = (result: LookupResult, from = linkedState()) =>
    trayOf(run(lookedUp(from, result), REVIEW), "outcome");

  it("says why, for each answer a look-up can give", () => {
    expect(review({ status: "none", path: "blind" })).toMatchObject({ outcome: "none" });
    expect(review({ status: "conflict", path: "blind" })).toMatchObject({ outcome: "conflict" });
    expect(review({ status: "unavailable" })).toMatchObject({ outcome: "unavailable" });
    expect(review({ status: "expired", path: "blind", expiredAt: iso(NOW) })).toMatchObject({
      outcome: "expired",
      expiredAt: iso(NOW),
    });
    expect(review({ status: "rate_limited", retryAfter: 30 })).toMatchObject({
      outcome: "rate_limited",
      retryUntil: NOW + 30_000,
    });
  });

  it("says the same when Stellar finds out inside the payment", () => {
    const lost = (result: LookupResult) =>
      run(sending, { type: "RECIPIENT_LOST", result, at: NOW });
    expect(trayOf(lost(foundInfo({ owner: "x" })), "outcome").outcome).toBe("moved");
    const none = lost({ status: "none", path: "blind" });
    expect(trayOf(none, "outcome").outcome).toBe("none");
    // The line under the number says what is true now, not what it said before.
    expect(none.pay.lookup).toMatchObject({ status: "done", result: { status: "none" } });
    expect(none.activity).toBe(sending.activity);
  });

  it("ticks the last step only when the number that was turned off refused a payment", () => {
    const none: LookupResult = { status: "none", path: "blind" };
    const blocked = run(lookedUp(unlinkedState(), none), REVIEW);
    expect(trayOf(blocked, "outcome").afterUnlink).toBe(true);
    expect(blocked.guide.done.blocked).toBe(true);

    // Seeing it in the look-up is not trying to pay it.
    expect(lookedUp(unlinkedState(), none).guide.done.blocked).toBe(false);
    // Another number that leads nowhere says nothing about this one.
    const other = run(lookedUp(unlinkedState(), none, "7700900777"), REVIEW);
    expect(trayOf(other, "outcome").afterUnlink).toBe(false);
    expect(other.guide.done.blocked).toBe(false);
    // Not being able to ask is not a refusal.
    const offline = run(lookedUp(unlinkedState(), { status: "unavailable" }), REVIEW);
    expect(offline.guide.done.blocked).toBe(false);
  });

  it("ticks it as well when the payment was already on its way", () => {
    const off = { ...sending, mine: unlinkedState().mine };
    const state = run(off, {
      type: "RECIPIENT_LOST",
      result: { status: "none", path: "blind" },
      at: NOW,
    });
    expect(trayOf(state, "outcome").afterUnlink).toBe(true);
    expect(state.guide.done.blocked).toBe(true);
  });
});

describe("making a payment repeat", () => {
  const receipt = run(sending, SENT);
  const order = standingOrder({ id: "7" });

  it("is offered on a receipt only, once", () => {
    expect(run(confirming, { type: "REPEAT_REQUESTED" })).toBe(confirming);
    const asking = run(receipt, { type: "REPEAT_REQUESTED" });
    expect(trayOf(asking, "receipt").repeat).toBe("asking");
    expect(run(asking, { type: "REPEAT_REQUESTED" })).toBe(asking);
    const made = run(asking, { type: "ORDER_MADE", order });
    expect(trayOf(made, "receipt")).toMatchObject({ repeat: "done", order });
    expect(made.orders).toEqual([order]);
    expect(run(made, { type: "REPEAT_REQUESTED" })).toBe(made);
  });

  it("can be tried again when it did not work", () => {
    const state = run(receipt, { type: "REPEAT_REQUESTED" }, { type: "ORDER_FAILED" });
    expect(trayOf(state, "receipt").repeat).toBe("failed");
    expect(trayOf(run(state, { type: "REPEAT_REQUESTED" }), "receipt").repeat).toBe("asking");
  });

  it("is listed even when the receipt was closed meanwhile", () => {
    const state = run(
      receipt,
      { type: "REPEAT_REQUESTED" },
      { type: "TRAY_CLOSED" },
      { type: "ORDER_MADE", order },
    );
    expect(state.orders).toEqual([order]);
    expect(state.pay.tray.kind).toBe("closed");
  });
});

describe("without a rate for XLM", () => {
  it("never makes up a price", () => {
    const dollars = run({ ...sending, rates: null }, failed({ reason: "no_line" }));
    expect(run(dollars, { type: "SEND_IN_XLM" }).pay.tray.kind).not.toBe("confirm");
    const broke = { ...fromPasskey, rates: null, guest: { ...fromPasskey.guest, dollars: false } };
    const theirs = run(broke, failed({ reason: "not_enough" }));
    expect(run(theirs, { type: "SEND_FROM_TEST", now: NOW }).pay.tray.kind).not.toBe("confirm");
  });
});
