import { describe, expect, it } from "vitest";
import {
  DAY,
  NOW,
  OWN,
  PASSKEY,
  TEST,
  addressOf,
  claimBy,
  iso,
  linkedState,
  lookedUp,
  payingFromTheirs,
  mineOf,
  recordInfo,
  run,
  standingOrder,
  txHref,
  unlinkedState,
} from "../test-kit";
import { createInitialState, type State } from ".";

const start = createInitialState();

describe("keeping the number for longer", () => {
  const keeping = run(linkedState(PASSKEY), { type: "KEEP_REQUESTED" });
  const longer = {
    ...claimBy(PASSKEY).record,
    claimedAt: iso(NOW),
    expiresAt: iso(NOW + 60 * DAY),
  };

  it("changes when the link ends, and nothing about the person", () => {
    expect(keeping.mine).toEqual({
      kind: "keeping",
      claim: claimBy(PASSKEY),
      stage: "linking",
      proof: null,
    });
    const state = run(
      { ...keeping, balance: { USDC: 1, XLM: 1 } },
      { type: "KEEP_DONE", record: longer, href: txHref("k"), at: NOW },
    );
    expect(state.mine).toEqual({
      kind: "linked",
      claim: { ...claimBy(PASSKEY), record: longer },
      problem: null,
      kept: true,
    });
    expect(state.activity[0]).toMatchObject({ kind: "kept", number: OWN, href: txHref("k") });
    // The same wallet is behind it, so its balance is still the right one.
    expect(state.balance).toEqual({ USDC: 1, XLM: 1 });
    expect(state.guide).toBe(keeping.guide);
  });

  it("shows what Telegram has to be asked only while it waits for the answer", () => {
    const asked = run(keeping, { type: "PROOF_ASKED", clientId: "42", nonce: "n" });
    expect(asked.mine).toMatchObject({ kind: "keeping", proof: { clientId: "42", nonce: "n" } });
    const checking = run(asked, { type: "PROOF_STARTED", at: NOW });
    expect(checking.mine).toMatchObject({ kind: "keeping", stage: "proof", proof: null });
  });

  it("knows since when the device checks the answer, also after a look at another tab", () => {
    const checking = run(
      keeping,
      { type: "PROOF_STARTED", at: NOW },
      { type: "TAB_CHANGED", tab: "pay" },
      { type: "TAB_CHANGED", tab: "mine" },
    );
    expect(checking.mine).toMatchObject({ checkingSince: NOW });
    // The next try counts from its own beginning.
    const failed = run(checking, { type: "KEEP_FAILED", reason: "no_proof", at: NOW });
    expect(run(failed, { type: "KEEP_REQUESTED" }).mine).toEqual(keeping.mine);
    expect(run(start, { type: "PROOF_STARTED", at: NOW })).toBe(start);
  });

  it("goes back without a word when the person did not go through with it", () => {
    const state = run(keeping, { type: "KEEP_LEFT" });
    expect(state.mine).toEqual({ kind: "linked", claim: claimBy(PASSKEY), problem: null });
    expect(state.activity).toBe(keeping.activity);
  });

  it("leaves the link as it was when it did not work, and says why", () => {
    const failed = run(keeping, { type: "KEEP_FAILED", reason: "other_number", at: NOW });
    const problem = { what: "keep", reason: "other_number", retryUntil: null };
    expect(failed.mine).toEqual({ kind: "linked", claim: claimBy(PASSKEY), problem });
    const wait = run(keeping, {
      type: "KEEP_FAILED",
      reason: "rate_limited",
      retryAfter: 60,
      at: NOW,
    });
    expect(wait.mine).toMatchObject({ problem: { retryUntil: NOW + 60_000 } });
    const stopped = run(keeping, { type: "CHANGE_STOPPED" });
    expect(stopped.mine).toMatchObject({ problem: { what: "keep", reason: "stopped" } });
    // The next try starts with a clean line.
    expect(run(failed, { type: "KEEP_REQUESTED" }).mine).toEqual(keeping.mine);
  });

  it("needs a number that nothing else is happening to", () => {
    for (const state of [start, keeping, unlinkedState()]) {
      expect(run(state, { type: "KEEP_REQUESTED" })).toBe(state);
    }
    expect(run(keeping, { type: "MOVE_REQUESTED", to: null })).toBe(keeping);
    expect(run(keeping, { type: "UNLINK_REQUESTED" })).toBe(keeping);
    for (const late of [
      { type: "KEEP_LEFT" },
      { type: "KEEP_DONE", record: longer, at: NOW },
      { type: "KEEP_FAILED", reason: "failed", at: NOW },
    ] as const) {
      const state = linkedState(PASSKEY);
      expect(run(state, late)).toBe(state);
    }
  });
});

describe("moving the number to another wallet", () => {
  const moving = run(linkedState(TEST), { type: "MOVE_REQUESTED", to: PASSKEY });

  it("keeps the number and the person, and changes the wallet", () => {
    expect(moving.mine).toEqual({
      kind: "moving",
      claim: claimBy(TEST),
      to: PASSKEY,
      stage: "wallet",
      asked: null,
    });
    const record = recordInfo({ owner: addressOf("passkey"), ownerSince: iso(NOW) });
    const state = run(
      { ...moving, balance: { USDC: 1, XLM: 1 } },
      { type: "CHANGE_STAGE", stage: "approve", asked: PASSKEY },
      { type: "CHANGE_STAGE", stage: "linking", asked: PASSKEY },
      { type: "MOVE_DONE", wallet: PASSKEY, record, href: txHref("m"), at: NOW },
    );
    const { claim } = mineOf(state, "linked");
    expect(claim).toEqual({ number: OWN, source: "demo", wallet: PASSKEY, record });
    expect(claim.record.mark).toBe(claimBy(TEST).record.mark);
    // The balance on the screen was the old wallet's.
    expect(state.balance).toBeNull();
    expect(state.guide.done.move).toBe(true);
    expect(state.activity[0]).toMatchObject({ kind: "moved", number: OWN, href: txHref("m") });
  });

  it("knows which of the two wallets is being asked", () => {
    const approve = { type: "CHANGE_STAGE", stage: "approve" } as const;
    expect(run(moving, { ...approve, asked: TEST }).mine).toMatchObject({ asked: TEST });
    const second = run(moving, { ...approve, asked: TEST }, { ...approve, asked: PASSKEY });
    expect(second.mine).toMatchObject({ stage: "approve", asked: PASSKEY });
  });

  it("leaves the number where it was when it did not work, and says why", () => {
    for (const reason of ["cancelled", "low_funds", "unknown", "no_money"] as const) {
      const state = run(moving, { type: "CHANGE_FAILED", reason });
      expect(state.mine).toEqual({
        kind: "linked",
        claim: claimBy(TEST),
        problem: { what: "move", reason },
      });
      expect(state.guide.done.move).toBe(false);
    }
    const stopped = run(moving, { type: "CHANGE_STOPPED" });
    expect(stopped.mine).toMatchObject({ problem: { what: "move", reason: "stopped" } });
  });

  it("starts with a clean line after one that failed", () => {
    const failed = run(moving, { type: "CHANGE_FAILED", reason: "failed" });
    const again = run(failed, { type: "MOVE_REQUESTED", to: null });
    expect(again.mine).toEqual({
      kind: "moving",
      claim: claimBy(TEST),
      to: null,
      stage: "wallet",
      asked: null,
    });
  });

  it("needs a number that nothing else is happening to", () => {
    const record = recordInfo({ owner: addressOf("passkey") });
    const done = { type: "MOVE_DONE", wallet: PASSKEY, record, kept: true, at: NOW } as const;
    const sending = run(moving, done, { type: "AFTER_MOVE_REQUESTED" });
    for (const state of [start, moving, unlinkedState(), sending]) {
      expect(run(state, { type: "MOVE_REQUESTED", to: null })).toBe(state);
    }
    expect(
      run(linkedState(), { type: "MOVE_DONE", wallet: TEST, record: recordInfo(), at: NOW }).mine,
    ).toMatchObject({ kind: "linked", claim: claimBy(TEST) });
  });
});

describe("turning the number off", () => {
  const unlinking = run(linkedState(), { type: "UNLINK_REQUESTED" });

  it("keeps the number on the screen and lists only the checks that ran", () => {
    expect(unlinking.mine).toMatchObject({ kind: "unlinking", stage: "linking" });
    let state = run(unlinking, {
      type: "UNLINK_DONE",
      unlinkedAt: iso(NOW),
      href: txHref("u"),
      at: NOW,
    });
    expect(state.mine).toEqual({
      kind: "unlinked",
      claim: claimBy(TEST),
      at: iso(NOW),
      readers: [],
    });
    expect(state.guide.done).toMatchObject({ unlink: true, blocked: false });
    expect(state.activity[0]).toMatchObject({ kind: "unlinked", number: OWN, href: txHref("u") });

    state = run(
      state,
      { type: "READER_STARTED", id: "thisApp" },
      { type: "READER_RESULT", id: "thisApp", status: "not-found" },
      // No answer is expected from this one, so it must not show up.
      { type: "READER_RESULT", id: "walletLookup", status: "not-found" },
    );
    expect(mineOf(state, "unlinked").readers).toEqual([{ id: "thisApp", status: "not-found" }]);
  });

  it("stays on when it did not work, and can be tried again", () => {
    const failed = run(unlinking, { type: "CHANGE_FAILED", reason: "other_account" });
    expect(failed.mine).toEqual({
      kind: "linked",
      claim: claimBy(TEST),
      problem: { what: "unlink", reason: "other_account" },
    });
    expect(failed.guide.done.unlink).toBe(false);
    expect(failed.activity.map((item) => item.kind)).toEqual(["linked"]);
    expect(run(failed, { type: "UNLINK_REQUESTED" }).mine.kind).toBe("unlinking");
  });

  it("shows only the stages that an unlink has", () => {
    const asked = { type: "CHANGE_STAGE", stage: "approve", asked: TEST } as const;
    expect(run(unlinking, asked).mine).toMatchObject({ stage: "approve" });
    expect(run(unlinking, { ...asked, stage: "money" })).toBe(unlinking);
  });

  it("is worth doing with the next number too, while nobody has tried to pay one that is off", () => {
    const { claim } = mineOf(linkedState(), "linked");
    const next = [
      { type: "SETUP_STARTED", how: "test" },
      { type: "SETUP_DONE", ...claim, at: NOW },
    ] as const;
    const off = unlinkedState();
    expect(off.guide.done.unlink).toBe(true);
    expect(run(off, ...next).guide.done.unlink).toBe(false);
    const { guide } = off;
    const tried = { ...off, guide: { ...guide, done: { ...guide.done, blocked: true } } };
    expect(run(tried, ...next).guide.done).toMatchObject({ unlink: true, blocked: true });
  });

  it("drops a check that answers after the next number was started", () => {
    const next = run(unlinkedState(), { type: "SETUP_STARTED", how: "test" });
    expect(run(next, { type: "READER_STARTED", id: "thisApp" })).toBe(next);
    expect(run(next, { type: "READER_RESULT", id: "thisApp", status: "found" })).toBe(next);
  });
});

describe("starting over", () => {
  const busy = (): State =>
    run(
      payingFromTheirs(linkedState(PASSKEY)),
      { type: "RATES_READ", rates: { at: iso(NOW), dollarsPer: { XLM: 0.1 } } },
      { type: "ORDER_MADE", order: standingOrder() },
      { type: "NOTE_CHANGED", note: "Lunch" },
      { type: "AMOUNT_CHANGED", amount: 9 },
    );

  it("forgets the number, the payment and the person's own wallet", () => {
    const state = run(busy(), { type: "START_OVER" });
    expect(state.mine).toEqual({ kind: "start" });
    expect(state.tab).toBe("mine");
    expect(state.pay).toMatchObject({
      note: "",
      amount: 1,
      prefill: "sample",
      tray: { kind: "closed" },
    });
    expect(state.wallets).toMatchObject({ connected: null, source: "passkey" });
    expect(state.incoming.items).toEqual([]);
    expect(Object.values(state.guide.done)).not.toContain(true);
  });

  it("keeps what stays true: the wallet made here, what happened, and what repeats", () => {
    const before = busy();
    const state = run(before, { type: "START_OVER" });
    expect(state.wallets.passkey).toEqual({ address: addressOf("passkey") });
    expect(state.activity).toEqual(before.activity);
    expect(state.orders).toEqual(before.orders);
    expect(state.rates).toEqual(before.rates);
    expect(state.guest).toEqual(before.guest);
  });

  it("keeps what is known of the money in the wallet made here, and of no other", () => {
    const balance = { USDC: 20, XLM: 100 };
    const read = { type: "BALANCE_READ", balance } as const;
    const open = { type: "SETUP_WALLET", wallet: PASSKEY } as const;
    const over = { type: "START_OVER" } as const;
    expect(run(linkedState(PASSKEY), read, over).balance).toEqual(balance);
    // With no number before it either: nothing would read it again.
    expect(run(start, open, read, over).balance).toEqual(balance);

    const elsewhere = run(linkedState(TEST), open, read);
    expect(run(elsewhere, over).balance).toBeNull();
    const off = run(
      elsewhere,
      { type: "UNLINK_REQUESTED" },
      { type: "UNLINK_DONE", unlinkedAt: iso(NOW), at: NOW },
    );
    expect(off.balance).toEqual(balance);
    expect(run(off, { type: "SETUP_STARTED", how: "test" }).balance).toBeNull();
  });

  it("drops a look-up that was still running", () => {
    const looking = run(busy(), { type: "PAY_OWN" });
    const { seq } = looking.pay;
    const state = run(looking, { type: "START_OVER" });
    const late = run(state, {
      type: "LOOKUP_RESULT",
      seq,
      result: { status: "unavailable" },
      at: NOW,
    });
    expect(late).toBe(state);
  });

  it("waits until nothing is on its way", () => {
    const sending = run(
      lookedUp(linkedState()),
      { type: "REVIEW", now: NOW },
      { type: "SEND_CONFIRMED" },
    );
    const opening = run(start, { type: "SAVED_WALLET_FOUND" }, { type: "OPEN_REQUESTED" });
    const running = run(start, { type: "SETUP_STARTED", how: "test" });
    const moving = run(linkedState(), { type: "MOVE_REQUESTED", to: null });
    const unlinking = run(linkedState(), { type: "UNLINK_REQUESTED" });
    for (const state of [sending, opening, running, moving, unlinking]) {
      expect(run(state, { type: "START_OVER" })).toBe(state);
    }
  });
});
