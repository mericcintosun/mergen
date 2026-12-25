import { describe, expect, it } from "vitest";
import {
  NOW,
  OWN,
  PASSKEY,
  REAL,
  TEST,
  THEIRS,
  addressOf,
  claimBy,
  iso,
  linkedState,
  mineOf,
  run,
  txHref,
  unlinkedState,
} from "../test-kit";
import { GUIDE_STEPS, createInitialState, type Event } from ".";

const start = createInitialState();
const done = (over: Partial<Extract<Event, { type: "SETUP_DONE" }>> = {}): Event => ({
  type: "SETUP_DONE",
  ...claimBy(TEST),
  at: NOW,
  ...over,
});

describe("a fresh visit", () => {
  it("has no number, no wallet, no money and nothing ticked", () => {
    expect(start.mine).toEqual({ kind: "start" });
    expect(start.wallets).toMatchObject({ source: "test", passkey: null, connected: null });
    expect(start.guest).toEqual({ phase: "idle", owner: null, payer: null, dollars: null });
    expect(start).toMatchObject({ balance: null, rates: null, people: {}, orders: [] });
    expect(start.activity).toEqual([]);
    expect(GUIDE_STEPS.filter((step) => start.guide.done[step])).toEqual([]);
  });
});

describe("setting a number up", () => {
  it("begins with the wallet, and moves on only when something really happened", () => {
    let state = run(start, { type: "SETUP_STARTED", how: "passkey" });
    expect(state.mine).toEqual({
      kind: "setup",
      how: "passkey",
      source: "demo",
      wallet: null,
      stage: "wallet",
      number: null,
      proof: null,
      tabs: false,
      error: null,
    });

    state = run(state, { type: "SETUP_WALLET", wallet: PASSKEY });
    expect(state.mine).toMatchObject({ wallet: PASSKEY, stage: "wallet" });
    // The wallet is there from now on, whatever happens to the number.
    expect(state.wallets.passkey).toEqual({ address: addressOf("passkey") });

    state = run(state, { type: "SETUP_STAGE", stage: "money" });
    expect(state.mine).toMatchObject({ stage: "money", number: null });
  });

  it("shows the number as soon as it is known, before it leads anywhere", () => {
    const state = run(
      start,
      { type: "SETUP_STARTED", how: "test" },
      { type: "SETUP_STAGE", stage: "number" },
      { type: "SETUP_NUMBER", number: OWN },
    );
    expect(state.mine).toMatchObject({ kind: "setup", number: OWN, stage: "linking" });
    expect(state.guide.done.link).toBe(false);
    expect(state.activity).toEqual([]);
  });

  it("goes straight to the number when there is a wallet already", () => {
    const opened = run(start, { type: "OPENED", address: addressOf("passkey"), remembered: true });
    expect(run(opened, { type: "SETUP_STARTED", how: "passkey" }).mine).toMatchObject({
      wallet: PASSKEY,
      stage: "number",
    });
    // Asking for a test wallet does not take the other one.
    expect(run(opened, { type: "SETUP_STARTED", how: "test" }).mine).toMatchObject({
      wallet: null,
      stage: "wallet",
    });
    expect(run(start, { type: "SETUP_STARTED", how: "own", wallet: THEIRS }).mine).toMatchObject({
      wallet: THEIRS,
      stage: "number",
    });
  });

  it("ignores a second start while one is running or a number is there", () => {
    const running = run(start, { type: "SETUP_STARTED", how: "passkey" });
    expect(run(running, { type: "SETUP_STARTED", how: "test" })).toBe(running);
    const linked = linkedState();
    expect(run(linked, { type: "SETUP_STARTED", how: "test" })).toBe(linked);
  });

  it("can start again after the number was turned off", () => {
    const again = run(unlinkedState(PASSKEY), { type: "SETUP_STARTED", how: "passkey" });
    expect(again.mine).toMatchObject({ kind: "setup", wallet: PASSKEY, stage: "number" });
  });

  it("asks the person to show that a number is theirs, when they want to use it", () => {
    let state = run(
      start,
      { type: "SETUP_STARTED", how: "passkey", source: "telegram" },
      { type: "PROOF_ASKED", clientId: "42", nonce: "n" },
    );
    expect(state.mine).toMatchObject({ stage: "number", proof: { clientId: "42", nonce: "n" } });
    state = run(state, { type: "SETUP_NUMBER", number: OWN });
    expect(state.mine).toMatchObject({ proof: null, number: OWN });
  });

  it("shows that number while the device checks the answer, before anything is linked", () => {
    const state = run(
      start,
      { type: "SETUP_STARTED", how: "passkey", source: "telegram" },
      { type: "PROOF_ASKED", clientId: "42", nonce: "n" },
      { type: "PROOF_STARTED", at: NOW },
    );
    // Telegram has answered, so nothing is asked for any more.
    expect(state.mine).toMatchObject({ stage: "proof", proof: null, number: null });
    expect(state.mine).toMatchObject({ checkingSince: NOW });
    expect(run(state, { type: "SETUP_NUMBER", number: REAL }).mine).toMatchObject({
      stage: "proof",
      number: REAL,
    });
  });

  it("goes on with a made-up number when the person says so, and stays with it", () => {
    const state = run(
      start,
      { type: "SETUP_STARTED", how: "passkey", source: "telegram" },
      { type: "PROOF_ASKED", clientId: "42", nonce: "n" },
      { type: "MADE_UP_CHOSEN" },
    );
    expect(state.mine).toMatchObject({ source: "demo", proof: null });
    const again = run(
      state,
      { type: "SETUP_FAILED", reason: "unavailable", at: NOW },
      { type: "SETUP_RETRY" },
    );
    expect(again.mine).toMatchObject({ source: "demo" });
    expect(run(start, { type: "MADE_UP_CHOSEN" })).toBe(start);
  });

  it("asks for a login, and keeps the question of the practice login next to Telegram's", () => {
    const asked = { type: "PROOF_ASKED", clientId: "42", nonce: "n" } as const;
    const begun = run(start, { type: "SETUP_STARTED", how: "passkey", source: "telegram" });
    expect(run(begun, asked).mine).toMatchObject({ proof: { nonce: "n", practice: null } });
    const practice = { clientId: "43", nonce: "m" };
    expect(run(begun, { ...asked, practice }).mine).toMatchObject({
      source: "telegram",
      proof: { clientId: "42", nonce: "n", practice },
    });
  });

  it("keeps a free number for the practice login for as long as that is asked", () => {
    const free = { type: "PRACTICE_NUMBER", number: "+12125550142" } as const;
    const begun = run(start, { type: "SETUP_STARTED", how: "passkey", source: "telegram" });
    const practice = { clientId: "43", nonce: "m" };
    const asked = run(begun, { type: "PROOF_ASKED", clientId: "42", nonce: "n", practice });
    expect(run(asked, free).mine).toMatchObject({
      proof: { clientId: "42", nonce: "n", practice: { ...practice, number: free.number } },
    });
    // It can come too late, or where there is no practice login.
    const later = run(asked, { type: "PROOF_STARTED", at: NOW });
    const without = run(begun, { type: "PROOF_ASKED", clientId: "42", nonce: "n" });
    for (const state of [start, begun, later, without]) expect(run(state, free)).toBe(state);
  });

  it("speaks of the login that the person has chosen, also when they try again", () => {
    const begun = run(start, { type: "SETUP_STARTED", how: "passkey", source: "telegram" });
    const chosen = run(begun, { type: "LOGIN_CHOSEN", login: "practice" });
    expect(chosen.mine).toMatchObject({ kind: "setup", source: "practice" });
    // The same choice again changes nothing, and nothing is chosen where nobody was asked.
    expect(run(chosen, { type: "LOGIN_CHOSEN", login: "practice" })).toBe(chosen);
    expect(run(start, { type: "LOGIN_CHOSEN", login: "practice" })).toBe(start);

    const again = run(
      chosen,
      { type: "SETUP_FAILED", reason: "no_proof", at: NOW },
      { type: "SETUP_RETRY" },
    );
    expect(again.mine).toMatchObject({ source: "practice", error: null });
    // Telegram is still one press away, and then it is Telegram that is meant.
    expect(run(again, { type: "LOGIN_CHOSEN", login: "telegram" }).mine).toMatchObject({
      source: "telegram",
    });
  });

  it("links: a fresh list of payments, one line in Activity and the first tick", () => {
    const before = run(linkedState(), {
      type: "PAYMENT_ARRIVED",
      payment: {
        id: "1",
        hash: "h",
        from: addressOf("stranger"),
        amount: "1",
        currency: "XLM",
        at: iso(NOW),
        memo: null,
      },
      via: "poll",
      href: txHref("h"),
      at: NOW,
    });
    const state = run(
      before,
      { type: "UNLINK_REQUESTED" },
      { type: "UNLINK_DONE", unlinkedAt: iso(NOW), at: NOW },
      { type: "BALANCE_READ", balance: { USDC: 1, XLM: 2 } },
      { type: "SETUP_STARTED", how: "test" },
      done({ href: txHref("link") }),
    );
    expect(state.mine).toEqual({ kind: "linked", claim: claimBy(TEST), problem: null });
    expect(state.incoming).toMatchObject({ items: [], totals: { USDC: 0, XLM: 0 } });
    expect(state.balance).toBeNull();
    expect(state.guide.done.link).toBe(true);
    expect(state.activity[0]).toMatchObject({ kind: "linked", number: OWN, href: txHref("link") });
  });

  it("pays from the wallet that was made here, and never from one it was not asked to", () => {
    expect(linkedState(PASSKEY).wallets.source).toBe("passkey");
    expect(linkedState(TEST).wallets.source).toBe("test");
    expect(linkedState(THEIRS).wallets.source).toBe("test");
  });

  it("drops a result that comes when nobody is waiting for one", () => {
    expect(run(start, done())).toBe(start);
    expect(run(start, { type: "SETUP_NUMBER", number: OWN })).toBe(start);
    expect(run(start, { type: "SETUP_FAILED", reason: "taken", at: NOW })).toBe(start);
  });
});

describe("when setting up does not work", () => {
  const failed = (reason: "taken" | "unavailable" | "passkey_cancelled" = "unavailable") =>
    run(
      start,
      { type: "SETUP_STARTED", how: "passkey" },
      { type: "SETUP_WALLET", wallet: PASSKEY },
      { type: "SETUP_STAGE", stage: "number" },
      { type: "SETUP_NUMBER", number: OWN },
      { type: "SETUP_FAILED", reason, at: NOW },
    );

  it("says why, forgets the number that was not linked and keeps the wallet", () => {
    const state = failed("taken");
    expect(state.mine).toMatchObject({
      kind: "setup",
      wallet: PASSKEY,
      number: null,
      error: { reason: "taken", retryUntil: null },
    });
    expect(state.guide.done.link).toBe(false);
    expect(state.activity).toEqual([]);
  });

  it("goes on with the wallet that was made when the person tries again", () => {
    const state = run(failed(), { type: "SETUP_RETRY" });
    expect(state.mine).toMatchObject({ wallet: PASSKEY, stage: "number", error: null });
    // Without an error there is nothing to try again.
    expect(run(state, { type: "SETUP_RETRY" })).toBe(state);
  });

  it("keeps the kind of number the person asked for", () => {
    const state = run(
      start,
      { type: "SETUP_STARTED", how: "passkey", source: "telegram" },
      { type: "SETUP_FAILED", reason: "not_proven", at: NOW },
      { type: "SETUP_RETRY" },
    );
    expect(state.mine).toMatchObject({ how: "passkey", source: "telegram", proof: null });
  });

  it("starts with Telegram again after this device could not check the answer", () => {
    const state = run(
      start,
      { type: "SETUP_STARTED", how: "passkey", source: "telegram" },
      { type: "SETUP_WALLET", wallet: PASSKEY },
      { type: "PROOF_STARTED", at: NOW },
      { type: "SETUP_NUMBER", number: REAL },
      { type: "SETUP_FAILED", reason: "no_proof", at: NOW },
    );
    expect(state.mine).toMatchObject({ number: null, error: { reason: "no_proof" } });
    expect(run(state, { type: "SETUP_RETRY" }).mine).toMatchObject({
      wallet: PASSKEY,
      source: "telegram",
      stage: "number",
      proof: null,
    });
  });

  it("waits as long as the service asked it to", () => {
    const state = run(
      start,
      { type: "SETUP_STARTED", how: "test" },
      { type: "SETUP_FAILED", reason: "rate_limited", retryAfter: 90, at: NOW },
    );
    expect(state.mine).toMatchObject({ error: { retryUntil: NOW + 90_000 } });
  });

  it("lets the test wallets be made again after they could not be", () => {
    const state = run(
      start,
      { type: "SETUP_STARTED", how: "test" },
      { type: "GUEST_STEP", step: "funding" },
      { type: "GUEST_FAILED", at: NOW },
      { type: "SETUP_FAILED", reason: "no_money", at: NOW },
      { type: "SETUP_RETRY" },
    );
    expect(state.guest.phase).toBe("idle");
    expect(state.mine).toMatchObject({ stage: "wallet", error: null });
  });

  it("can be left, and then a late answer links nothing", () => {
    const running = run(start, { type: "SETUP_STARTED", how: "passkey" });
    expect(run(running, { type: "SETUP_LEFT" })).toBe(running);
    const left = run(failed(), { type: "SETUP_LEFT" });
    expect(left.mine).toEqual({ kind: "start" });
    expect(left.wallets.passkey).not.toBeNull();
    expect(run(left, done())).toBe(left);
  });

  it("shows no number after the person stopped waiting for their wallet", () => {
    const state = run(
      start,
      { type: "SETUP_STARTED", how: "own", wallet: THEIRS },
      { type: "SETUP_NUMBER", number: OWN },
      { type: "SETUP_STAGE", stage: "approve" },
      { type: "CHANGE_STOPPED" },
    );
    expect(state.mine).toMatchObject({ wallet: THEIRS, error: { reason: "stopped" } });
    // Nothing was linked, so the screen must not go on showing it.
    expect(mineOf(state, "setup").number).toBeNull();
  });
});

describe("coming back to a wallet that was made here", () => {
  const locked = run(start, { type: "SAVED_WALLET_FOUND" });

  it("offers to open it, and says why it did not open", () => {
    const waiting = { kind: "locked", known: true, opening: false };
    expect(locked.mine).toEqual({ ...waiting, error: null });
    const opening = run(locked, { type: "OPEN_REQUESTED" });
    expect(opening.mine).toMatchObject({ opening: true, error: null });
    expect(run(opening, { type: "OPEN_REQUESTED" })).toBe(opening);
    const failed = run(opening, { type: "OPEN_FAILED", reason: "cancelled" });
    expect(failed.mine).toEqual({ ...waiting, error: "cancelled" });
    expect(run(failed, { type: "OPEN_REQUESTED" }).mine).toMatchObject({ error: null });
  });

  it("is offered only on the first screen", () => {
    const linked = linkedState();
    expect(run(linked, { type: "SAVED_WALLET_FOUND" })).toBe(linked);
  });

  it("shows the number again, which is no news", () => {
    const state = run(
      locked,
      { type: "OPEN_REQUESTED" },
      { type: "SETUP_WALLET", wallet: PASSKEY },
      done({ ...claimBy(PASSKEY), restored: true }),
    );
    expect(state.mine).toMatchObject({ kind: "linked", claim: { number: OWN, wallet: PASSKEY } });
    expect(state.wallets).toMatchObject({
      source: "passkey",
      passkey: { address: PASSKEY.address },
    });
    expect(state.guide.done.link).toBe(true);
    expect(state.activity).toEqual([]);
  });

  it("opens the wallet alone when no number leads to it any more", () => {
    const state = run(
      locked,
      { type: "OPEN_REQUESTED" },
      { type: "OPENED", address: addressOf("passkey"), remembered: true },
    );
    expect(state.mine).toEqual({ kind: "start" });
    expect(state.wallets).toMatchObject({
      source: "passkey",
      passkey: { address: PASSKEY.address },
    });
    expect(state.guide.done.link).toBe(false);
  });

  it("knows that the number is gone, until the person starts again", () => {
    const lost = run(
      locked,
      { type: "OPEN_REQUESTED" },
      { type: "OPENED", address: addressOf("passkey"), remembered: true, lost: true },
    );
    expect(lost.mine).toEqual({ kind: "start", lost: true });
    expect(run(lost, { type: "START_OVER" }).mine).toEqual({ kind: "start" });
    const failed = run(
      lost,
      { type: "SETUP_STARTED", how: "test" },
      { type: "SETUP_FAILED", reason: "taken", at: NOW },
    );
    expect(run(failed, { type: "SETUP_LEFT" }).mine).toEqual({ kind: "start" });
  });

  it("can be skipped, but not while it opens", () => {
    expect(run(locked, { type: "OPEN_SKIPPED" }).mine).toEqual({ kind: "start" });
    expect(run(locked, { type: "SETUP_STARTED", how: "test" }).mine).toMatchObject({ how: "test" });
    const opening = run(locked, { type: "OPEN_REQUESTED" });
    expect(run(opening, { type: "OPEN_SKIPPED" })).toBe(opening);
    expect(run(opening, { type: "SETUP_STARTED", how: "test" })).toBe(opening);
  });

  it("remembers who was paid before, and trusts this visit more than the last one", () => {
    const now = { mark: 2, owner: "new" };
    const state = run(
      { ...locked, people: { a: now } },
      {
        type: "PEOPLE_READ",
        people: { a: { mark: 1, owner: "old" }, b: { mark: 3, owner: "other" } },
      },
    );
    expect(state.people).toEqual({ a: now, b: { mark: 3, owner: "other" } });
  });
});

describe("a wallet that this device does not know of", () => {
  const picking = run(start, { type: "OPEN_REQUESTED", pick: true });
  const opened = run(picking, {
    type: "OPENED",
    address: PASSKEY.address,
    remembered: false,
  });

  it("is picked from the browser's list, from the first screen only", () => {
    expect(picking.mine).toEqual({ kind: "locked", known: false, opening: true, error: null });
    const linked = linkedState();
    expect(run(linked, { type: "OPEN_REQUESTED", pick: true })).toBe(linked);
    expect(run(start, { type: "OPEN_REQUESTED" })).toBe(start);
  });

  it("can be picked again when nothing came of it, and left", () => {
    const failed = run(picking, { type: "OPEN_FAILED", reason: "not_found" });
    expect(failed.mine).toMatchObject({ known: false, opening: false, error: "not_found" });
    expect(run(failed, { type: "OPEN_REQUESTED" }).mine).toEqual(picking.mine);
    expect(run(failed, { type: "OPEN_SKIPPED" }).mine).toEqual({ kind: "start" });
  });

  it("is open, and the person is asked which number leads to it", () => {
    expect(opened.mine).toEqual({ kind: "recall", checking: false, error: null });
    expect(opened.wallets).toMatchObject({
      source: "passkey",
      passkey: { address: PASSKEY.address },
    });
  });

  it("checks one number at a time, and says what came of it", () => {
    const checking = run(opened, { type: "RECALL_REQUESTED" });
    expect(checking.mine).toEqual({ kind: "recall", checking: true, error: null });
    expect(run(checking, { type: "RECALL_REQUESTED" })).toBe(checking);
    // Neither a new number nor a fresh start while it is being checked.
    expect(run(checking, { type: "SETUP_STARTED", how: "passkey" })).toBe(checking);
    expect(run(checking, { type: "START_OVER" })).toBe(checking);

    const failed = run(checking, { type: "RECALL_FAILED", reason: "elsewhere" });
    expect(failed.mine).toEqual({ kind: "recall", checking: false, error: "elsewhere" });
    expect(run(failed, { type: "RECALL_REQUESTED" }).mine).toMatchObject({ error: null });
    expect(run(start, { type: "RECALL_REQUESTED" })).toBe(start);
    expect(run(start, { type: "RECALL_FAILED", reason: "failed" })).toBe(start);
  });

  it("shows the number again when it was theirs", () => {
    const state = run(
      opened,
      { type: "RECALL_REQUESTED" },
      done({ ...claimBy(PASSKEY), restored: true }),
    );
    expect(state.mine).toMatchObject({ kind: "linked", claim: { number: OWN, wallet: PASSKEY } });
    expect(state.activity).toEqual([]);
  });

  it("can have a new number when nobody remembers the old one", () => {
    const state = run(opened, { type: "SETUP_STARTED", how: "passkey" });
    expect(state.mine).toMatchObject({ kind: "setup", wallet: PASSKEY, stage: "number" });
  });
});
