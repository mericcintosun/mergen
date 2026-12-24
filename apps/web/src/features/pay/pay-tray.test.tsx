// @vitest-environment happy-dom
import { act } from "react";
import { picturesInWords } from "@mergenpay/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { formatPhone } from "@/lib/format";
import type { LookupResult, RecordInfo, SendFailure, State } from "@/state/machine";
import {
  DAY,
  FRIEND,
  NOW,
  OPTION,
  OWN,
  OWN_TYPED,
  PASSKEY,
  PRACTICE,
  TELEGRAM,
  THEIRS,
  addressOf,
  deferred,
  foundInfo,
  hashOf,
  iso,
  linkedState,
  lookedUp,
  payingFromTheirs,
  practising,
  recordInfo,
  refusal,
  run,
  txHref,
} from "@/state/test-kit";
import { leave, plain, show, words } from "../test-screen";
import { PayTray } from "./pay-tray";

vi.mock("@mergenpay/passkey/support", () => ({ unlockMethod: () => "touch-id" }));

afterEach(async () => {
  await leave();
  vi.useRealTimers();
});

const rates = { at: iso(NOW), dollarsPer: { XLM: 0.1 } };
const FRIENDS = addressOf("stranger");
const number = formatPhone(FRIEND);
/** Somebody else's number, and who has it. */
const FRIENDS_ID = "d".repeat(64);
const FRIEND_TYPED = FRIEND.slice(3);
const friend = (over: Partial<RecordInfo> = {}) =>
  foundInfo({ identifier: FRIENDS_ID, owner: FRIENDS, ...over }, FRIEND);

/** The confirm step for 5 dollars to a friend's number. */
function reviewed(
  from: State = linkedState(),
  result: LookupResult = friend(),
  typed = FRIEND_TYPED,
) {
  return run(
    lookedUp(from, result, typed),
    { type: "RATES_READ", rates },
    { type: "AMOUNT_CHANGED", amount: 5 },
    { type: "REVIEW", now: NOW },
  );
}
const sending = (state: State) => run(state, { type: "SEND_CONFIRMED" });
const failed = (state: State, reason: SendFailure, unknown = false) =>
  run(sending(state), {
    type: "SEND_FAILED",
    code: reason,
    reason,
    unknown,
    href: txHref(hashOf("e")),
    at: NOW,
  });
const fromPasskey = linkedState(PASSKEY);
const fromTheirs = payingFromTheirs(linkedState());
const title = () => plain(document.querySelector('[role="dialog"] h2')?.textContent);
/** Holds the button down for as long as it takes. */
async function hold(page: Awaited<ReturnType<typeof show>>, ms = 1_000) {
  // Not by its words: after a press that was too short it says something else for a moment.
  const button = page.all("[data-holding]")[0]!;
  await act(async () => {
    button.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await vi.advanceTimersByTimeAsync(ms);
  });
  await act(async () => {
    button.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", bubbles: true }));
    await vi.advanceTimersByTimeAsync(500);
  });
}

describe("the last look before money moves", () => {
  it("says that Telegram has confirmed the number, when it is somebody's own", async () => {
    const state = reviewed(linkedState(), friend({ attester: TELEGRAM }));
    const page = await show(<PayTray />, { state });
    expect(page.says("number.confirmed")).toBe(true);
  });

  it("says of a practice number that it is one, before the payer agrees", async () => {
    const state = reviewed(linkedState(), friend({ attester: PRACTICE }));
    const page = await show(<PayTray />, { state, config: practising });
    expect(page.says("number.practice")).toBe(true);
    expect(page.says("number.confirmed")).toBe(false);
  });

  it("says how much, to which number, from which wallet, and shows who has it", async () => {
    const page = await show(<PayTray />, { state: reviewed() });
    expect(title()).toBe(words("tray.confirm.title", { money: "$5", number }));
    expect(page.says("tray.confirm.fromTest")).toBe(true);
    expect(page.all('[data-slot="pictures"]')[0]?.getAttribute("aria-label")).toBe(
      picturesInWords(40_217, "en"),
    );
    expect(page.says("tray.confirm.first")).toBe(true);
    expect(page.text()).not.toContain(FRIENDS.slice(0, 6));
    // A made-up number goes by our word, and nothing is claimed about it.
    expect(page.says("number.confirmed")).toBe(false);
    await page.press("tray.confirm.cancel");
    expect(page.state().pay.tray.kind).toBe("closed");
    expect(page.sdk.prepareCheckedPayment).not.toHaveBeenCalled();
  });

  it("knows the person's own number, and warns them of nobody", async () => {
    vi.useFakeTimers({ now: NOW });
    const mine = foundInfo({ ownerSince: iso(NOW - DAY) });
    const own = run(linkedState(), { type: "PAY_OWN" });
    const { seq } = own.pay;
    const state = run(
      own,
      { type: "LOOKUP_RESULT", seq, result: mine, at: NOW },
      { type: "REVIEW", now: NOW },
    );
    const page = await show(<PayTray />, { state });
    expect(page.says("pictures.mine")).toBe(true);
    expect(page.says("tray.confirm.mine")).toBe(true);
    expect(page.says("tray.confirm.isNew", { ago: "1 day ago" })).toBe(false);
    // The next thing to see is the money, so "Done" goes there.
    await hold(page);
    expect(page.state().pay.tray.kind).toBe("receipt");
    await page.press("tray.receipt.done");
    expect(page.state()).toMatchObject({ tab: "mine", pay: { tray: { kind: "closed" } } });
  });

  it("sends after a hold, and nothing after a short press", async () => {
    vi.useFakeTimers({ now: NOW });
    const page = await show(<PayTray />, { state: reviewed() });
    await hold(page, 300);
    expect(page.state().pay.tray.kind).toBe("confirm");
    expect(page.says("tray.confirm.holding")).toBe(true);
    await hold(page);
    expect(page.state().pay.tray.kind).toBe("receipt");
    expect(page.sdk.submitSigned).toHaveBeenCalledTimes(1);
  });

  it("takes the fingerprint as the yes, with the wallet that was made here", async () => {
    const page = await show(<PayTray />, { state: reviewed(fromPasskey) });
    expect(page.find("tray.confirm.hold")).toBeNull();
    await page.press("tray.confirm.passkey", { method: "Touch ID" });
    expect(page.passkeys.sign).toHaveBeenCalledTimes(1);
    expect(page.state().pay.tray.kind).toBe("receipt");
  });

  it("stands in the way when the number has a new owner, until the pictures match", async () => {
    const paid = { ...fromPasskey, people: { [FRIENDS_ID]: { mark: 1, owner: FRIENDS } } };
    const page = await show(<PayTray />, { state: reviewed(paid) });
    expect(title()).toBe(words("tray.confirm.changedTitle"));
    expect(page.find("tray.confirm.passkey", { method: "Touch ID" })).toBeNull();
    expect(page.find("tray.confirm.hold")).toBeNull();
    // Not sending is the first thing offered.
    expect(page.all('[role="dialog"] button')[0]?.textContent).toBe(words("tray.confirm.dont"));
    await page.press("tray.confirm.sure");
    expect(title()).toBe(words("tray.confirm.title", { money: "$5", number }));
    await page.press("tray.confirm.passkey", { method: "Touch ID" });
    expect(page.state().pay.tray.kind).toBe("receipt");
  });

  it("says since when, for a number that was linked or moved a short while ago", async () => {
    vi.useFakeTimers({ now: NOW });
    const since = friend({ ownerSince: iso(NOW - 2 * DAY) });
    const fresh = await show(<PayTray />, { state: reviewed(linkedState(), since) });
    expect(fresh.says("tray.confirm.isNew", { ago: "2 days ago" })).toBe(true);

    const { mark } = recordInfo();
    const paid = { ...linkedState(), people: { [FRIENDS_ID]: { mark, owner: "older" } } };
    const moved = await show(<PayTray />, { state: reviewed(paid, since) });
    expect(moved.says("tray.confirm.moved", { ago: "2 days ago" })).toBe(true);
    expect(moved.says("tray.confirm.isNew", { ago: "2 days ago" })).toBe(false);
  });

  it("says how much XLM it is when it is paid in XLM", async () => {
    const inXlm = run(
      lookedUp(linkedState(), friend(), FRIEND_TYPED),
      { type: "RATES_READ", rates },
      { type: "AMOUNT_CHANGED", amount: 5 },
      { type: "CURRENCY_CHOSEN", currency: "XLM" },
      { type: "NOTE_CHANGED", note: "Lunch" },
      { type: "REVIEW", now: NOW },
    );
    const page = await show(<PayTray />, { state: inXlm });
    expect(title()).toBe(words("tray.confirm.title", { money: "$5", number }));
    expect(page.says("tray.confirm.rate", { money: "50 XLM" })).toBe(true);
    expect(page.text()).toContain("Lunch");
  });
});

describe("while it is on its way", () => {
  it("can be stopped only as long as a wallet of the person's is being asked", async () => {
    const approval = deferred<string>();
    const page = await show(<PayTray />, {
      state: failed(reviewed(fromTheirs), "cancelled"),
      wallets: { sign: () => approval.promise },
    });
    await page.press("tray.failed.retry");
    expect(page.says("tray.sending.approve")).toBe(true);
    await page.press("tray.sending.stop");
    expect(page.says("tray.failed.reasons.stopped")).toBe(true);
    expect(page.sdk.submitSigned).not.toHaveBeenCalled();

    const ours = await show(<PayTray />, { state: sending(reviewed()) });
    expect(ours.says("tray.sending.body", { money: "$5", number })).toBe(true);
    expect(ours.all('[role="dialog"] button')).toHaveLength(0);
  });
});

describe("after it was sent", () => {
  const sent = (state: State) =>
    run(sending(state), {
      type: "SEND_SUCCEEDED",
      hash: hashOf("a"),
      href: txHref(hashOf("a")),
      at: NOW,
    });

  it("says so, with the way to see it on Stellar", async () => {
    const page = await show(<PayTray />, { state: sent(reviewed()) });
    expect(page.says("tray.receipt.sent", { money: "$5", number })).toBe(true);
    expect(page.find("tray.receipt.view")?.getAttribute("href")).toBe(txHref(hashOf("a")));
    // Our test wallet is gone with the page, and so would be the way to stop the payments.
    expect(page.find("tray.receipt.repeat")).toBeNull();
    expect(page.says("tray.receipt.repeatFrom", { method: "Touch ID" })).toBe(true);
    await page.press("tray.receipt.done");
    // It went to somebody else: the person stays where they pay.
    expect(page.state()).toMatchObject({ tab: "pay", pay: { tray: { kind: "closed" } } });
  });

  it("is news for the owner, when they paid their own number to see it work", async () => {
    const mine = reviewed(linkedState(), foundInfo(), OWN_TYPED);
    const page = await show(<PayTray />, { state: sent(mine) });
    expect(page.says("number.arrived", { money: "$5" })).toBe(true);
    expect(page.says("tray.receipt.title")).toBe(false);
    expect(page.says("tray.receipt.own")).toBe(true);
    expect(page.says("tray.receipt.sent", { money: "$5", number: formatPhone(OWN) })).toBe(false);
    // Nobody pays themselves every month.
    expect(page.says("tray.receipt.repeatFrom", { method: "Touch ID" })).toBe(false);
    const theirs = reviewed(fromPasskey, foundInfo({ owner: PASSKEY.address }), OWN_TYPED);
    const paid = await show(<PayTray />, { state: sent(theirs) });
    expect(paid.says("tray.receipt.sent", { money: "$5", number: formatPhone(OWN) })).toBe(true);
    expect(paid.find("tray.receipt.repeat")).toBeNull();
  });

  it("can repeat it every month, from the wallet that stays", async () => {
    vi.useFakeTimers({ now: NOW });
    const page = await show(<PayTray />, { state: sent(reviewed(fromPasskey)) });
    // How often and when is said before the press.
    expect(page.says("tray.receipt.repeatHint", { times: 5, date: "January 16" })).toBe(true);
    vi.mocked(page.sdk.createOrder).mockRejectedValueOnce(refusal("unavailable"));
    await page.press("tray.receipt.repeat");
    expect(page.says("tray.receipt.repeatFailed")).toBe(true);
    await page.press("tray.receipt.repeat");
    expect(page.says("tray.receipt.repeats", { times: 5 })).toBe(true);
    expect(page.find("tray.receipt.repeat")).toBeNull();
  });

  it("says when the next one is due, and that the link ends before it, or may", async () => {
    vi.useFakeTimers({ now: NOW });
    const receipt = async (days: number) => {
      const until = friend({ expiresAt: iso(NOW + days * DAY) });
      const page = await show(<PayTray />, { state: sent(reviewed(fromPasskey, until)) });
      await page.press("tray.receipt.repeat");
      return page;
    };
    const said = () =>
      [...document.querySelectorAll('[role="status"] p')].map((line) => plain(line.textContent));
    const both = [
      words("tray.receipt.repeats", { times: 5 }),
      words("tray.receipt.repeatsNext", { date: "January 16" }),
    ];
    // A made-up number is linked for a week, and the first payment is due in thirty days.
    const week = await receipt(7);
    const before = words("orders.outlook.endsBefore", { date: "December 24" });
    expect(said()).toEqual([...both, before]);
    // It says what was made, also when the list is read again and Stellar is a moment behind.
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(week.state().orders).toEqual([]);
    expect(said()).toEqual([...both, before]);

    // A person's own number is linked for thirty days as well, so both can fall on one day. The
    // sentence has to be true then too: the payment goes out at some time within a day.
    await receipt(30);
    expect(said()).toEqual([...both, words("orders.outlook.endsBefore", { date: "January 16" })]);
    await receipt(30.1);
    expect(said()).toEqual([...both, words("orders.outlook.mayEnd", { date: "January 16" })]);

    await receipt(32);
    expect(said()).toEqual(both);
  });

  it("does not offer to repeat it to a practice number, which is linked for a day", async () => {
    const at = async (attester: string) => {
      const state = sent(reviewed(fromPasskey, friend({ attester })));
      const page = await show(<PayTray />, { state, config: practising });
      expect(page.says("tray.receipt.sent", { money: "$5", number })).toBe(true);
      return page.find("tray.receipt.repeat") !== null;
    };
    expect(await at(PRACTICE)).toBe(false);
    expect(await at(TELEGRAM)).toBe(true);
  });
});

describe("after it did not go through", () => {
  it("has a sentence for every reason", async () => {
    const reasons: SendFailure[] = [
      "stopped",
      "no_funds",
      "not_enough",
      "no_line",
      "no_dollars",
      "rate_moved",
      "cancelled",
      "no_answer",
      "wrong_network",
      "other_account",
      "changed",
      "wallet_failed",
    ];
    for (const reason of reasons) {
      const page = await show(<PayTray />, { state: failed(reviewed(fromTheirs), reason) });
      expect(page.says(`tray.failed.reasons.${reason}`), reason).toBe(true);
    }
    const refused = await show(<PayTray />, { state: failed(reviewed(), "refused") });
    expect(refused.says("tray.failed.body")).toBe(true);
  });

  it("offers the one thing that helps", async () => {
    const test = await show(<PayTray />, { state: failed(reviewed(fromTheirs), "not_enough") });
    await test.press("tray.failed.useTest");
    expect(test.state().pay.tray).toMatchObject({ kind: "confirm", from: { kind: "test" } });

    const xlm = await show(<PayTray />, { state: failed(reviewed(), "no_line") });
    await xlm.press("tray.failed.useXlm");
    expect(xlm.state().pay.tray).toMatchObject({ kind: "confirm", money: { currency: "XLM" } });

    const again = await show(<PayTray />, { state: failed(reviewed(), "refused") });
    await again.press("tray.failed.retry");
    expect(again.state().pay.tray.kind).toBe("receipt");

    // The amount has to be worked out again, so the person looks at it once more.
    const moved = await show(<PayTray />, { state: failed(reviewed(), "rate_moved") });
    await moved.press("tray.failed.retry");
    expect(moved.state().pay.tray.kind).toBe("closed");
  });

  it("offers nothing that would do nothing", async () => {
    const state = { ...failed(reviewed(), "no_line"), rates: null };
    const page = await show(<PayTray />, { state });
    expect(page.find("tray.failed.useXlm")).toBeNull();
    await page.press("tray.close");
    expect(page.state().pay.tray.kind).toBe("closed");
  });

  it("never says that nothing was sent when nobody knows, and looking comes first", async () => {
    const page = await show(<PayTray />, {
      state: failed(reviewed(fromTheirs), "refused", true),
    });
    expect(title()).toBe(words("tray.failed.unknownTitle"));
    expect(page.says("tray.failed.unknown")).toBe(true);
    expect(page.says("tray.failed.body")).toBe(false);
    const [first] = page.all('[role="dialog"] a, [role="dialog"] button');
    expect(first?.getAttribute("href")).toBe(txHref(hashOf("e")));
    // The link is to the payment. It does not carry the address of the person's wallet.
    expect(document.body.innerHTML).not.toContain(THEIRS.address);
    expect(page.find("tray.failed.useTest")).toBeNull();
  });
});

describe("when there is nobody to send it to", () => {
  const none: LookupResult = { status: "none", path: "blind" };
  const at = async (result: LookupResult, from: State = linkedState()) =>
    show(<PayTray />, { state: reviewed(from, result) });

  it("says why, and what to do next", async () => {
    const nobody = await at(none);
    expect(title()).toBe(words("tray.outcome.none.title"));
    expect(nobody.says("tray.outcome.none.body")).toBe(true);

    const expired = await at({ status: "expired", path: "blind", expiredAt: iso(NOW) });
    expect(title()).toBe(words("tray.outcome.expired.title"));
    await expired.press("tray.outcome.expired.action");
    expect(expired.state().pay).toMatchObject({ national: "", tray: { kind: "closed" } });

    const offline = await at({ status: "unavailable" });
    await offline.press("tray.outcome.unavailable.action");
    expect(offline.state().pay.lookup.status).toBe("looking");

    await at({ status: "conflict", path: "blind" });
    expect(title()).toBe(words("tray.outcome.conflict.title"));
  });

  it("is the good news after the person turned their own number off", async () => {
    const off = run(
      linkedState(),
      { type: "UNLINK_REQUESTED" },
      { type: "UNLINK_DONE", unlinkedAt: iso(NOW), at: NOW },
    );
    const page = await show(<PayTray />, { state: reviewed(off, none, OWN_TYPED) });
    expect(title()).toBe(words("tray.outcome.none.afterOffTitle"));
    expect(page.says("tray.outcome.none.afterOff")).toBe(true);
    expect(page.state().guide.done.blocked).toBe(true);
  });

  it("waits out too many tries", async () => {
    vi.useFakeTimers({ now: NOW });
    const page = await at({ status: "rate_limited", retryAfter: 30 });
    expect(page.says("tray.outcome.rateLimited.body", { remaining: "0:30" })).toBe(true);
    expect(page.find("tray.outcome.rateLimited.action")?.disabled).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    await page.press("tray.outcome.rateLimited.action");
    expect(page.state().pay.lookup.status).toBe("looking");
  });

  it("names the person's wallet, and never shows its address", async () => {
    const page = await show(<PayTray />, { state: reviewed(fromTheirs) });
    expect(page.says("tray.confirm.fromOwn", { wallet: OPTION.name })).toBe(true);
    expect(page.text()).not.toContain(THEIRS.address.slice(0, 6));
  });
});
