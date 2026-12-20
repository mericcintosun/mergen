// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { formatPhone } from "@/lib/format";
import { createInitialState, type StandingOrder, type State } from "@/state/machine";
import {
  DAY,
  NOW,
  OWN,
  PASSKEY,
  addressOf,
  deferred,
  foundInfo,
  hashOf,
  iso,
  linkedState,
  lookedUp,
  recordInfo,
  refusal,
  run,
  txHref,
  type World,
} from "@/state/test-kit";
import { leave, plain, show, words } from "../test-screen";
import ActivityScreen from "./activity-screen";

afterEach(async () => {
  await leave();
  vi.useRealTimers();
});

const number = formatPhone(OWN);
const rows = () => [...document.querySelectorAll<HTMLElement>("li[data-kind]")];

describe("what happened in this visit", () => {
  const busy = run(
    lookedUp(linkedState(), foundInfo({ owner: addressOf("stranger") })),
    { type: "NOTE_CHANGED", note: "Lunch" },
    { type: "REVIEW", now: NOW },
    { type: "SEND_CONFIRMED" },
    { type: "SEND_SUCCEEDED", hash: hashOf("a"), href: txHref(hashOf("a")), at: NOW },
    { type: "TRAY_CLOSED" },
    {
      type: "PAYMENT_ARRIVED",
      payment: {
        id: "1",
        hash: hashOf("b"),
        from: addressOf("stranger"),
        amount: "50.0000000",
        currency: "XLM",
        at: iso(NOW - 2 * DAY),
        memo: null,
      },
      via: "poll",
      href: txHref(hashOf("b")),
      at: NOW,
    },
    { type: "UNLINK_REQUESTED" },
    { type: "UNLINK_DONE", unlinkedAt: iso(NOW), at: NOW },
  );

  it("is one plain sentence each, newest first, with its own time", async () => {
    vi.useFakeTimers({ now: NOW });
    const page = await show(<ActivityScreen />, { state: busy });
    expect(rows().map((row) => row.dataset.kind)).toEqual([
      "unlinked",
      "received",
      "sent",
      "linked",
    ]);
    const [unlinked, received, sent, linked] = rows().map((row) => plain(row.textContent));
    expect(unlinked).toContain(words("activity.unlinked", { number }));
    expect(received).toContain(words("activity.received", { money: "50 XLM" }));
    expect(received).toContain("2 days ago");
    expect(sent).toContain(words("activity.sent", { money: "$1", number }));
    expect(sent).toContain("Lunch");
    expect(linked).toContain(words("activity.linked", { number }));
    expect(page.says("activity.empty.title")).toBe(false);
  });

  it("links each to Stellar, by a name that says which one it is", async () => {
    vi.useFakeTimers({ now: NOW });
    const page = await show(<ActivityScreen />, { state: busy });
    const links = page.all("li[data-kind] a");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      txHref(hashOf("b")),
      txHref(hashOf("a")),
    ]);
    const what = words("activity.sent", { money: "$1", number });
    expect(plain(links[1]?.getAttribute("aria-label"))).toBe(
      words("activity.viewLabel", { what, when: words("time.justNow") }),
    );
  });

  it("says when there is nothing yet, and that the list goes with the page", async () => {
    const page = await show(<ActivityScreen />, { state: createInitialState() });
    expect(page.says("activity.empty.title")).toBe(true);
    expect(page.says("activity.footnote")).toBe(true);
    expect(page.says("orders.title")).toBe(false);
  });
});

describe("a wallet on this device that is not open yet", () => {
  type Opened = Awaited<ReturnType<NonNullable<NonNullable<World["passkeys"]>["open"]>>>;
  // A reload on this tab: the device knows of a wallet, as "Welcome back" does.
  const reloaded: State = { ...createInitialState(), tab: "activity" };
  const locked = run(reloaded, { type: "SAVED_WALLET_FOUND" });
  const primaries = () => document.querySelectorAll('[data-slot="button"][data-variant="default"]');

  it("says to open it, with the button and the action of coming back", async () => {
    const opened = deferred<Opened>();
    const page = await show(<ActivityScreen />, {
      state: locked,
      passkeys: { open: () => opened.promise },
    });
    expect(page.says("activity.empty.locked")).toBe(true);
    expect(page.says("activity.empty.title")).toBe(false);
    expect(page.says("activity.footnote")).toBe(true);
    expect(primaries()).toHaveLength(1);

    await page.press("open.action");
    expect(page.passkeys.open).toHaveBeenCalledTimes(1);
    expect(page.state().mine).toMatchObject({ kind: "locked", opening: true });
    expect(page.find("open.opening")?.disabled).toBe(true);

    await act(async () => opened.resolve({ ok: false, reason: "cancelled" }));
    expect(page.says("open.errors.cancelled")).toBe(true);
    expect(page.find("open.action")?.disabled).toBe(false);
  });

  it("is not offered where this device has no wallet", async () => {
    const page = await show(<ActivityScreen />, { state: reloaded });
    expect(page.says("activity.empty.title")).toBe(true);
    expect(page.says("activity.empty.locked")).toBe(false);
    expect(page.find("open.action")).toBeNull();
    expect(primaries()).toHaveLength(0);
  });
});

describe("payments that repeat", () => {
  const order = (over: Partial<StandingOrder> = {}): StandingOrder => ({
    id: "7",
    identifier: recordInfo().identifier,
    number: OWN,
    mark: 40_217,
    amount: "5.0000000",
    currency: "USDC",
    everySeconds: 30 * 86_400,
    left: 4,
    nextAt: iso(NOW + 30 * DAY),
    stopping: false,
    ...over,
  });
  const withOrders = (...orders: StandingOrder[]): State => ({ ...linkedState(PASSKEY), orders });
  /** Asking Stellar for the list gives back what the test put there. */
  const sdk = { readOrders: () => Promise.reject(refusal("unavailable")) };

  it("say how much, to whom, when next and how many are left", async () => {
    const orders = [
      order(),
      order({ id: "8", number: null, amount: "50.0000000", currency: "XLM" }),
    ];
    const page = await show(<ActivityScreen />, { state: withOrders(...orders), sdk });
    expect(page.says("orders.to", { money: "$5", number })).toBe(true);
    // The ledger has no phone numbers: one from an earlier visit is somebody they paid.
    expect(page.says("orders.toSomeone", { money: "50 XLM" })).toBe(true);
    expect(page.says("orders.left", { left: 4 })).toBe(true);
    expect(page.says("orders.next", { date: "January 16" })).toBe(true);
  });

  it("can be ended, each one for itself", async () => {
    const page = await show(<ActivityScreen />, {
      state: withOrders(order(), order({ id: "8" })),
      sdk,
    });
    vi.mocked(page.sdk.stopOrder).mockRejectedValueOnce(refusal("unavailable"));
    await page.press("orders.stop");
    expect(page.state().orders).toHaveLength(2);
    await act(async () => page.find("orders.stop")!.click());
    expect(page.state().orders.map(({ id }) => id)).toEqual(["8"]);
  });

  it("cannot be ended twice at once", async () => {
    const page = await show(<ActivityScreen />, {
      state: withOrders(order({ stopping: true })),
      sdk,
    });
    expect(page.find("orders.stopping")?.disabled).toBe(true);
  });
});
