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
  linkedTo,
  lookedUp,
  recordInfo,
  refusal,
  run,
  standingOrder,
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

  it("keeps the payment that was stopped after a change of wallets, with its link", async () => {
    vi.useFakeTimers({ now: NOW });
    const waiting = { status: "waiting", href: null } as const;
    const linked = linkedState();
    const moved = { ...linked.guide, afterMove: { old: waiting, fresh: waiting } };
    const stopped = { status: "stopped", href: txHref(hashOf("f")) } as const;
    const state = run(
      { ...linked, guide: moved },
      { type: "AFTER_MOVE_RESULT", which: "old", trial: stopped, at: NOW },
      { type: "UNLINK_REQUESTED" },
      { type: "UNLINK_DONE", unlinkedAt: iso(NOW), at: NOW },
    );
    expect(state.guide.afterMove).toBeNull();
    const page = await show(<ActivityScreen />, { state });
    const [, row] = rows();
    expect(plain(row!.textContent)).toContain(words("activity.refused", { money: "$1" }));
    expect(page.all("li[data-kind=refused] a").map((link) => link.getAttribute("href"))).toEqual([
      stopped.href,
    ]);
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
  const order = (over: Partial<StandingOrder> = {}) => standingOrder({ left: 4, ...over });
  const withOrders = (...orders: StandingOrder[]): State => ({ ...linkedState(PASSKEY), orders });
  /** Asking Stellar for the list gives back what the test put there. */
  const sdk = { readOrders: () => Promise.reject(refusal("unavailable")) };

  it("say how much, to whom, when next and how many are left", async () => {
    vi.useFakeTimers({ now: NOW });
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
    // What every one of them needs on its day is said once, over the list.
    expect(page.says("orders.note")).toBe(true);
  });

  it("say why one will not go out, or cannot, and what helps", async () => {
    vi.useFakeTimers({ now: NOW });
    const row = async (over: Partial<StandingOrder>) => {
      const page = await show(<ActivityScreen />, { state: withOrders(order(over)), sdk });
      return plain(page.all("section li p:last-of-type")[0]?.textContent);
    };
    const linked = (days: number): StandingOrder["link"] => ({
      state: "linked",
      until: iso(NOW + days * DAY),
    });
    const ENDED: StandingOrder["link"] = { state: "ended" };
    const nextAt = iso(NOW + 10 * DAY);
    const since = iso(NOW - 2 * DAY);
    const dates = (key: "next" | "due", date: string) =>
      `${words(`orders.${key}`, { date })} · ${words("orders.left", { left: 4 })}`;

    // The link lasts until the payment has gone out: there is nothing to say but the date.
    expect(await row({ nextAt, link: linked(12) })).toBe(dates("next", "December 27"));
    // It takes up to a day to go out, and a link that ends on that day may end first.
    expect(await row({ nextAt, link: linked(10.1) })).toBe(
      words("orders.outlook.mayEnd", { date: "December 27" }),
    );
    expect(await row({ nextAt, link: linked(7) })).toBe(
      words("orders.outlook.endsBefore", { date: "December 24" }),
    );
    expect(await row({ nextAt, link: ENDED })).toBe(words("orders.outlook.ended"));
    expect(await row({ nextAt: since, link: linked(7) })).toBe(words("orders.outlook.goes"));
    expect(await row({ nextAt: since, link: linked(0.1) })).toBe(
      words("orders.outlook.mayEnd", { date: "December 17" }),
    );
    expect(await row({ nextAt: since, link: ENDED })).toBe(
      words("orders.outlook.waits", { date: "January 14" }),
    );
    expect(await row({ nextAt: since, link: null })).toBe(dates("due", "December 15"));
  });

  it("say that the money is missing, for as long as it is", async () => {
    vi.useFakeTimers({ now: NOW });
    const due = {
      id: "7",
      identifier: recordInfo().identifier,
      mark: 40_217,
      assetId: "C-USDC",
      amount: "5",
      everySeconds: 30 * 86_400,
      left: 5,
      nextAt: NOW / 1000 - 60,
      note: null,
    };
    let USDC = "4.5";
    const page = await show(<ActivityScreen />, {
      state: linkedState(PASSKEY),
      sdk: {
        readOrders: async () => [due],
        readDirectory: async () => linkedTo(addressOf("stranger")),
        readBalances: async () => ({ XLM: "100", USDC }),
        askToRunOrder: async () => false,
      },
    });
    const missing = () => page.says("orders.outlook.noMoney", { date: "January 16" });
    expect(missing()).toBe(true);
    // Whatever way it came: what is in the wallet is read again, as the list is.
    USDC = "5";
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(missing()).toBe(false);
    expect(page.says("orders.outlook.goes")).toBe(true);
  });

  it("have no next date any more once nothing will go out", async () => {
    vi.useFakeTimers({ now: NOW });
    for (const [over, what] of [
      [{ link: { state: "off" } }, "off"],
      [{ link: { state: "someone-else" } }, "someoneElse"],
      [{ link: { state: "ended" }, nextAt: iso(NOW - 120 * DAY) }, "over"],
    ] as const) {
      const page = await show(<ActivityScreen />, { state: withOrders(order(over)), sdk });
      expect(page.says(`orders.outlook.${what}`), what).toBe(true);
      expect(page.all("section li p"), what).toHaveLength(2);
      // It can still be ended, so that it is off the list.
      expect(page.find("orders.stop"), what).not.toBeNull();
    }
  });

  it("learn it from Stellar while the list is open", async () => {
    vi.useFakeTimers({ now: NOW });
    const page = await show(<ActivityScreen />, {
      state: linkedState(PASSKEY),
      sdk: {
        readOrders: async () => [
          {
            id: "7",
            identifier: recordInfo().identifier,
            mark: 40_217,
            assetId: "C-USDC",
            amount: "5",
            everySeconds: 30 * 86_400,
            left: 5,
            nextAt: NOW / 1000 - 60,
            note: null,
          },
        ],
        readDirectory: async () => ({ status: "expired", expiredAt: NOW / 1000 }),
        askToRunOrder: async () => false,
      },
    });
    expect(page.says("orders.outlook.waits", { date: "January 16" })).toBe(true);
  });

  it("can be ended, each one for itself", async () => {
    const page = await show(<ActivityScreen />, {
      state: withOrders(order(), order({ id: "8" })),
      sdk,
    });
    vi.mocked(page.sdk.stopOrder).mockRejectedValueOnce(refusal("unavailable"));
    const heard = () => plain(document.querySelector('[role="status"]')!.textContent);
    expect(page.says("orders.notStopped")).toBe(false);
    await page.press("orders.stop");
    expect(page.state().orders).toHaveLength(2);
    expect(page.says("orders.notStopped")).toBe(true);
    expect(heard()).toBe("");
    await act(async () => page.find("orders.stop")!.click());
    expect(page.state().orders.map(({ id }) => id)).toEqual(["8"]);
    // Its row is gone, and the list below says what became of it.
    const [stopped] = rows().filter((row) => row.dataset.kind === "stopped");
    expect(plain(stopped?.textContent)).toContain(words("activity.stopped", { money: "$5" }));
    expect(stopped?.querySelector("a")?.getAttribute("href")).toBe(txHref(hashOf("8")));
    // The button that was pressed went with its row. Whoever listens is told all the same.
    expect(heard()).toBe(words("activity.stopped", { money: "$5" }));
  });

  it("cannot be ended twice at once, and the others wait for a moment", async () => {
    const page = await show(<ActivityScreen />, {
      state: withOrders(order({ stopping: true }), order({ id: "8" })),
      sdk,
    });
    expect(page.find("orders.stopping")?.disabled).toBe(true);
    expect(page.find("orders.stop")?.disabled).toBe(true);
  });
});
