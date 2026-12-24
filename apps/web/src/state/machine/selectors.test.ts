import { describe, expect, it } from "vitest";
import {
  DAY,
  NOW,
  OWN,
  PASSKEY,
  PRACTICE,
  TELEGRAM,
  THEIRS,
  iso,
  linkedState,
  lookedUp,
  recordInfo,
  run,
  standingOrder,
  unlinkedState,
} from "../test-kit";
import {
  GUIDE_STEPS,
  afterFailure,
  balanceInDollars,
  claimOf,
  createInitialState,
  guideChanges,
  guideNext,
  hasMoved,
  hasTabs,
  incomingTotals,
  isChanging,
  isOn,
  linkedSince,
  loginBehind,
  newsOf,
  outlookOf,
  payersBalance,
  setupSteps,
  walletBefore,
  type GuideStep,
  type OrderLink,
  type SendFailure,
  type SetupStage,
  type State,
} from ".";

const start = createInitialState();

describe("the three steps of setting up", () => {
  const at = (stage: SetupStage) =>
    setupSteps(
      run(start, { type: "SETUP_STARTED", how: "passkey" }, { type: "SETUP_STAGE", stage }).mine,
    );

  it("are done one after the other", () => {
    expect(setupSteps(start.mine)).toEqual({
      wallet: "waiting",
      number: "waiting",
      link: "waiting",
    });
    expect(at("wallet")).toEqual({ wallet: "active", number: "waiting", link: "waiting" });
    expect(at("money")).toEqual(at("wallet"));
    expect(at("number")).toEqual({ wallet: "done", number: "active", link: "waiting" });
    expect(at("approve")).toEqual({ wallet: "done", number: "done", link: "active" });
    expect(at("linking")).toEqual(at("approve"));
    // A person's own number is not done before their device has checked it.
    expect(at("proof")).toEqual(at("number"));
    expect(at("confirm")).toEqual(at("approve"));
  });

  it("begin with the wallet done for somebody who came back to one", () => {
    expect(walletBefore(start)).toBeNull();
    const back: State = { ...start, wallets: { ...start.wallets, passkey: PASSKEY } };
    expect(walletBefore(back)).toMatchObject({ kind: "passkey", address: PASSKEY.address });
    expect(setupSteps(back.mine, walletBefore(back))).toEqual({
      wallet: "done",
      number: "waiting",
      link: "waiting",
    });
    // From the press on, the steps say what really runs.
    const started = run(back, { type: "SETUP_STARTED", how: "passkey" });
    expect(walletBefore(started)).toBeNull();
  });

  it("show the one that did not work, and keep what was done", () => {
    const failed = run(
      start,
      { type: "SETUP_STARTED", how: "own", wallet: THEIRS },
      { type: "SETUP_STAGE", stage: "approve" },
      { type: "SETUP_FAILED", reason: "cancelled", at: NOW },
    );
    expect(setupSteps(failed.mine)).toEqual({ wallet: "done", number: "done", link: "error" });
  });
});

describe("the number the person has", () => {
  it("is there from the link until the next start", () => {
    expect(claimOf(start.mine)).toBeNull();
    const linked = linkedState(PASSKEY);
    for (const state of [
      linked,
      run(linked, { type: "KEEP_REQUESTED" }),
      run(linked, { type: "MOVE_REQUESTED", to: null }),
      run(linked, { type: "UNLINK_REQUESTED" }),
      unlinkedState(PASSKEY),
    ]) {
      expect(claimOf(state.mine)).toMatchObject({ number: OWN, wallet: PASSKEY });
    }
  });

  it("is busy while something about it is being written", () => {
    const running = run(start, { type: "SETUP_STARTED", how: "test" });
    expect(isChanging(running.mine)).toBe(true);
    const failed = run(running, { type: "SETUP_FAILED", reason: "taken", at: NOW });
    expect(isChanging(failed.mine)).toBe(false);
    expect(isChanging(linkedState().mine)).toBe(false);
    expect(isChanging(run(linkedState(), { type: "UNLINK_REQUESTED" }).mine)).toBe(true);
    expect(isChanging(run(linkedState(), { type: "KEEP_REQUESTED" }).mine)).toBe(true);
  });

  it("gets money from when it led to this wallet, also after it was kept for longer", () => {
    const linkedAt = iso(NOW - 6 * DAY);
    const fresh = { claimedAt: linkedAt, ownerSince: linkedAt };
    expect(linkedSince(recordInfo(fresh))).toBe(linkedAt);
    expect(linkedSince(recordInfo({ ...fresh, claimedAt: iso(NOW) }))).toBe(linkedAt);
    // A move dates the wallet anew. What had reached the new one before still counts, as ever.
    expect(linkedSince(recordInfo({ ...fresh, ownerSince: iso(NOW) }))).toBe(linkedAt);
  });
});

describe("a number that leads to the wallet", () => {
  const linked = linkedState(PASSKEY);
  const end = Date.parse(claimOf(linked.mine)!.record.expiresAt);

  it("does so until its link ends, also while it is being changed", () => {
    for (const { mine } of [
      linked,
      run(linked, { type: "KEEP_REQUESTED" }),
      run(linked, { type: "MOVE_REQUESTED", to: null }),
      run(linked, { type: "UNLINK_REQUESTED" }),
    ]) {
      expect(isOn(mine, end - 1), mine.kind).toBe(true);
      expect(isOn(mine, end), mine.kind).toBe(false);
    }
  });

  it("does so after a try that changed nothing, but not when somebody else has it now", () => {
    const after = (reason: "cancelled" | "taken") =>
      run(linked, { type: "KEEP_REQUESTED" }, { type: "KEEP_FAILED", reason, at: NOW }).mine;
    expect(isOn(after("cancelled"), NOW)).toBe(true);
    expect(isOn(after("taken"), NOW)).toBe(false);
  });

  it("is none before one was linked, and after it was turned off", () => {
    expect(isOn(start.mine, NOW)).toBe(false);
    expect(isOn(run(start, { type: "SETUP_STARTED", how: "test" }).mine, NOW)).toBe(false);
    expect(isOn(unlinkedState(PASSKEY).mine, NOW)).toBe(false);
  });
});

describe("what will become of a payment that repeats", () => {
  const MONTH = 30 * DAY;
  const until = (at: number): OrderLink => ({ state: "linked", until: iso(at) });
  const ENDED: OrderLink = { state: "ended" };
  /** Five left, the next one due at NOW + `dueIn`. */
  const outlook = (dueIn: number, link: OrderLink | null, left = 5) =>
    outlookOf(standingOrder({ nextAt: iso(NOW + dueIn), left, link }), NOW);

  it("is nothing to speak of while the link lasts until it has gone out", () => {
    const at = NOW + 10 * DAY;
    const fine = { at, due: false, left: 5, note: null };
    expect(outlook(10 * DAY, until(at + DAY + 1))).toEqual(fine);
    // Nobody has looked yet. The date is known all the same.
    expect(outlook(10 * DAY, null)).toEqual(fine);
  });

  it("says when the link may end first, because a payment takes up to a day to go out", () => {
    const at = NOW + 10 * DAY;
    for (const end of [at + 1, at + DAY]) {
      expect(outlook(10 * DAY, until(end)).note).toEqual({ what: "mayEnd", day: end });
    }
    // Due, and nobody has made it yet. From now on it is a day again.
    for (const dueFor of [0, 3 * DAY]) {
      for (const end of [NOW + 1, NOW + DAY]) {
        const note = { what: "mayEnd", day: end };
        expect(outlook(-dueFor, until(end))).toMatchObject({ due: true, note });
      }
    }
  });

  it("says when the link ends before that day", () => {
    const end = NOW + 10 * DAY;
    // Stellar turns a payment away in the same second in which the link ends.
    const note = { what: "endsBefore", day: end };
    expect(outlook(10 * DAY, until(end)).note).toEqual(note);
    expect(outlook(MONTH, until(end)).note).toEqual(note);
  });

  it("says that a link has ended, before that day and after it", () => {
    for (const link of [ENDED, until(NOW), until(NOW - DAY)]) {
      expect(outlook(DAY, link).note).toEqual({ what: "ended" });
      // Due since yesterday. It can wait until the one after it is due.
      const waits = { what: "waits", day: NOW - DAY + MONTH };
      expect(outlook(-DAY, link)).toMatchObject({ at: NOW - DAY, due: true, left: 5, note: waits });
    }
  });

  it("says that one is on its way when nothing about the number stops it", () => {
    const goes = { due: true, left: 5, note: { what: "goes" } };
    expect(outlook(0, until(NOW + DAY + 1))).toEqual({ at: NOW, ...goes });
    expect(outlook(-3 * DAY, until(NOW + DAY + 1))).toEqual({ at: NOW - 3 * DAY, ...goes });
    expect(outlook(-DAY, null)).toMatchObject({ due: true, note: null });
  });

  it("says that the wallet is short of money, once a payment is due", () => {
    const linked = until(NOW + 20 * DAY);
    const holding = (USDC: number, dueIn = -DAY, link = linked) =>
      outlookOf(standingOrder({ nextAt: iso(NOW + dueIn), link }), NOW, { USDC, XLM: 1_000 }).note;
    const noMoney = { what: "noMoney", day: NOW - DAY + MONTH };
    expect(holding(4.99)).toEqual(noMoney);
    expect(holding(5)).toEqual({ what: "goes" });
    // The person can help this one themselves, whatever the link does.
    expect(holding(0, -DAY, until(NOW + 1))).toEqual(noMoney);
    // With the money there it could not go out either.
    expect(holding(0, -DAY, ENDED)).toMatchObject({ what: "waits" });
    // There is time until its day.
    expect(holding(0, DAY)).toBeNull();
    // Nobody has read what is in the wallet.
    expect(outlook(-DAY, linked).note).toEqual({ what: "goes" });
  });

  it("goes by the wallet that pays, and not by the one behind the number", () => {
    const balance = { USDC: 0, XLM: 3 };
    const having = (state: State): State => ({ ...state, balance });
    const opened = { type: "OPENED", address: PASSKEY.address, remembered: true } as const;
    expect(payersBalance(having(run(start, opened)))).toBe(balance);
    expect(payersBalance(having(linkedState(PASSKEY)))).toBe(balance);
    expect(payersBalance(having(unlinkedState(PASSKEY)))).toBe(balance);
    // The number leads to another wallet of theirs, and that is the balance on the screen.
    const elsewhere = run(having(linkedState(THEIRS)), opened);
    expect(payersBalance(elsewhere)).toBeNull();
  });

  it("does not make up for a month that was missed, as on Stellar", () => {
    // The last second of the first month, and the first second of the next one.
    expect(outlook(1 - MONTH, ENDED)).toMatchObject({ at: NOW + 1 - MONTH, left: 5 });
    expect(outlook(-MONTH, ENDED)).toMatchObject({ at: NOW, due: true, left: 4 });
    expect(outlook(DAY - 2 * MONTH, ENDED)).toMatchObject({
      at: NOW + DAY - MONTH,
      left: 4,
      note: { what: "waits", day: NOW + DAY },
    });
  });

  it("is over when the last one has waited too long", () => {
    const over = { left: 0, note: { what: "over" } };
    expect(outlook(1 - MONTH, ENDED, 1)).toMatchObject({ left: 1, note: { what: "waits" } });
    expect(outlook(-MONTH, ENDED, 1)).toMatchObject(over);
    expect(outlook(-5 * MONTH, until(NOW + DAY))).toMatchObject(over);
  });

  it("is nothing any more when the number is off, or somebody else's", () => {
    for (const dueIn of [DAY, -DAY]) {
      expect(outlook(dueIn, { state: "off" })).toMatchObject({ left: 0, note: { what: "off" } });
      const theirs = { left: 0, note: { what: "someoneElse" } };
      expect(outlook(dueIn, { state: "someone-else" })).toMatchObject(theirs);
    }
  });
});

describe("the login behind a number", () => {
  const here: State = { ...start, telegram: TELEGRAM, practice: PRACTICE };
  const behind = (state: State, attester?: string) => loginBehind(state, recordInfo({ attester }));

  it("is Telegram's, when the contract vouches that looks at what Telegram has signed", () => {
    expect(behind(here, TELEGRAM)).toBe("telegram");
  });

  it("is a pretend one, when the practice contract vouches, and never passes for Telegram's", () => {
    expect(behind(here, PRACTICE)).toBe("practice");
  });

  it("is none for a made-up number, which goes by our word, and for an older note", () => {
    expect(behind(here, "G-ATTESTER")).toBeNull();
    expect(behind(here)).toBeNull();
  });

  it("is none where no such contract is named", () => {
    // Neither a record without a name nor one with somebody else's fits "no contract".
    for (const attester of [undefined, TELEGRAM, PRACTICE]) {
      expect(behind(start, attester), String(attester)).toBeNull();
    }
  });
});

describe("the guide's next step", () => {
  const after = (...steps: GuideStep[]): State => {
    const done = { ...start.guide.done };
    for (const step of steps) done[step] = true;
    return { ...start, guide: { ...start.guide, done } };
  };

  it("is the first that was not done, and none at the end", () => {
    expect(guideNext(start)).toBe("link");
    expect(guideNext(after("link", "move"))).toBe("receive");
    expect(guideNext(after(...GUIDE_STEPS))).toBeNull();
  });

  it("knows the change that its own button starts, unless the guide was put away", () => {
    const at = (...steps: GuideStep[]): State => ({
      ...linkedState(),
      guide: after(...steps).guide,
    });
    const moving = (state: State) => run(state, { type: "MOVE_REQUESTED", to: null });
    const ending = (state: State) => run(state, { type: "UNLINK_REQUESTED" });
    const move = at("link", "receive");
    const unlink = at("link", "receive", "move", "again");

    expect(guideChanges(moving(move))).toBe(true);
    expect(guideChanges(ending(unlink))).toBe(true);
    expect(guideChanges(run(moving(move), { type: "GUIDE_HIDDEN" }))).toBe(false);
    // Nothing is under way, or something that another button started.
    for (const state of [move, unlink, moving(unlink), ending(move), moving(at("link"))]) {
      expect(guideChanges(state)).toBe(false);
    }
  });
});

describe("what the line under the number is about", () => {
  const arrived = (at: number) =>
    ({
      type: "PAYMENT_ARRIVED",
      payment: {
        id: String(at),
        hash: "a",
        from: "G",
        amount: "5",
        currency: "USDC",
        at: iso(at),
        memo: null,
      },
      via: "poll",
      href: "",
      at,
    }) as const;
  const move = (state: State) =>
    run(
      state,
      { type: "MOVE_REQUESTED", to: null },
      { type: "MOVE_DONE", wallet: PASSKEY, record: recordInfo(), at: NOW },
    );

  it("is money that has just arrived, for ten minutes", () => {
    const paid = run(linkedState(), arrived(NOW));
    expect(newsOf(paid, NOW)).toMatchObject({ kind: "received", amount: "5" });
    expect(newsOf(paid, NOW + 9 * 60_000)).toMatchObject({ kind: "received" });
    expect(newsOf(paid, NOW + 10 * 60_000)).toBeNull();
  });

  it("is a change of wallets for as long as nothing else has happened", () => {
    expect(newsOf(linkedState(), NOW)).toBeNull();
    const moved = move(linkedState());
    expect(newsOf(moved, NOW + DAY)).toMatchObject({ kind: "moved", number: OWN });
    expect(hasMoved(linkedState())).toBe(false);
    expect(hasMoved(moved)).toBe(true);

    // Money that arrives is the news, and what is in the wallet still came after a change.
    const paid = run(moved, arrived(NOW));
    expect(newsOf(paid, NOW)).toMatchObject({ kind: "received" });
    expect(newsOf(paid, NOW + DAY)).toBeNull();
    expect(hasMoved(paid)).toBe(true);
  });

  it("is no change of wallets any more once the number was linked anew", () => {
    const { claim } = linkedState(PASSKEY).mine as Extract<State["mine"], { kind: "linked" }>;
    const again = run(
      move(linkedState()),
      { type: "UNLINK_REQUESTED" },
      { type: "UNLINK_DONE", unlinkedAt: iso(NOW), at: NOW },
      { type: "SETUP_STARTED", how: "passkey" },
      { type: "SETUP_DONE", ...claim, at: NOW },
    );
    expect(again.activity.some(({ kind }) => kind === "moved")).toBe(true);
    expect(hasMoved(again)).toBe(false);
  });
});

describe("the tabs", () => {
  it("are there once there is a wallet to look into, and on every page but the first", () => {
    expect(hasTabs(start)).toBe(false);
    expect(hasTabs(run(start, { type: "TAB_CHANGED", tab: "pay" }))).toBe(true);
    expect(hasTabs(linkedState())).toBe(true);
    expect(hasTabs(unlinkedState())).toBe(true);

    const back: State = { ...start, wallets: { ...start.wallets, passkey: PASSKEY } };
    expect(hasTabs(back)).toBe(true);
    // Whoever had them when they pressed "Start" keeps them, and nobody else gets them midway.
    expect(hasTabs(run(back, { type: "SETUP_STARTED", how: "passkey" }))).toBe(true);
    const first = run(start, { type: "SETUP_STARTED", how: "passkey" });
    expect(hasTabs(first)).toBe(false);
    expect(hasTabs({ ...first, wallets: back.wallets })).toBe(false);
  });
});

describe("what helps after a payment that did not go out", () => {
  const RATES = { type: "RATES_READ", rates: { at: "now", dollarsPer: { XLM: 0.1 } } } as const;
  const after = (reason: SendFailure, from: State = linkedState(), unknown = false) =>
    run(
      lookedUp(from),
      { type: "REVIEW", now: NOW },
      { type: "SEND_CONFIRMED" },
      { type: "SEND_FAILED", code: reason, reason, unknown, at: NOW },
    );
  const rated = run(linkedState(), RATES);
  const theirs = run(linkedState(PASSKEY), RATES);
  const broke = (state: State): State => ({ ...state, guest: { ...state.guest, dollars: false } });

  it("is our test wallet when the person's own cannot pay", () => {
    for (const reason of ["no_funds", "not_enough", "changed"] as const) {
      expect(afterFailure(after(reason, theirs))).toBe("test");
    }
    // It has no dollars, and there is no rate to work out how much XLM to send instead.
    expect(afterFailure(after("not_enough", broke(linkedState(PASSKEY))))).toBeNull();
    expect(afterFailure(after("not_enough", broke(theirs)))).toBe("test");
    // Ours has nothing behind it.
    expect(afterFailure(after("not_enough", rated))).toBe("retry");
  });

  it("is XLM when the payment cannot be made in dollars, while there is a rate", () => {
    for (const reason of ["no_line", "no_dollars"] as const) {
      expect(afterFailure(after(reason, rated))).toBe("xlm");
      expect(afterFailure(after(reason, linkedState()))).toBeNull();
    }
  });

  it("is another look when the price moved, and the same again otherwise", () => {
    expect(afterFailure(after("rate_moved", rated))).toBe("review");
    for (const reason of ["refused", "cancelled", "no_answer", "stopped"] as const) {
      expect(afterFailure(after(reason, theirs))).toBe("retry");
    }
  });

  it("is really possible: what it offers leads somewhere", () => {
    const test = after("not_enough", broke(theirs));
    expect(run(test, { type: "SEND_FROM_TEST", now: NOW }).pay.tray.kind).toBe("confirm");
    const xlm = after("no_line", rated);
    expect(run(xlm, { type: "SEND_IN_XLM" }).pay.tray.kind).toBe("confirm");
    const retry = after("cancelled", theirs);
    expect(run(retry, { type: "SEND_RETRY" }).pay.tray.kind).toBe("sending");
  });

  it("is nothing while there is no failure", () => {
    expect(afterFailure(linkedState())).toBeNull();
  });
});

describe("sums on the screen", () => {
  const received = (USDC: number, XLM: number): State => ({
    ...start,
    incoming: { ...start.incoming, totals: { USDC, XLM } },
  });

  it("show the currencies that came in, dollars first, and $0 before that", () => {
    expect(incomingTotals(start)).toEqual([{ currency: "USDC", amount: 0 }]);
    expect(incomingTotals(received(0, 15_000_000))).toEqual([{ currency: "XLM", amount: 1.5 }]);
    expect(incomingTotals(received(20_000_000, 10_000_000))).toEqual([
      { currency: "USDC", amount: 2 },
      { currency: "XLM", amount: 1 },
    ]);
  });

  it("add a balance up in dollars only when every part of it is known", () => {
    const balance = { USDC: 20, XLM: 100 };
    const rates = { at: "now", dollarsPer: { XLM: 0.1 } };
    expect(balanceInDollars({ ...start, balance, rates })).toBe(30);
    expect(balanceInDollars({ ...start, balance })).toBeNull();
    expect(balanceInDollars({ ...start, balance, rates: { ...rates, dollarsPer: {} } })).toBeNull();
    expect(balanceInDollars({ ...start, rates })).toBeNull();
  });
});
