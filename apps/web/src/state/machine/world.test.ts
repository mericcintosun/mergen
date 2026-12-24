import { describe, expect, it } from "vitest";
import {
  DAY,
  NOW,
  OWN,
  PASSKEY,
  addressOf,
  hashOf,
  iso,
  linkedState,
  lookedUp,
  run,
  standingOrder,
  txHref,
  unlinkedState,
} from "../test-kit";
import { createInitialState, type Event, type IncomingPaymentEvent, type State } from ".";

const arrived = (
  over: Partial<IncomingPaymentEvent> = {},
  via: "stream" | "poll" = "poll",
): Event => ({
  type: "PAYMENT_ARRIVED",
  payment: {
    id: "1",
    hash: hashOf("a"),
    from: addressOf("stranger"),
    amount: "1.0000000",
    currency: "USDC",
    at: iso(NOW),
    memo: null,
    ...over,
  },
  via,
  href: txHref(hashOf("a")),
  at: NOW,
});

describe("money that arrives", () => {
  it("is listed once, however it was seen", () => {
    const once = run(linkedState(), arrived({}, "stream"));
    expect(run(once, arrived({}, "poll"))).toBe(once);
    expect(once.incoming.items).toHaveLength(1);
    expect(once.incoming.lastArrivedId).toBe("1");
    expect(once.guide.done.receive).toBe(true);
    expect(once.activity[0]).toMatchObject({
      kind: "received",
      amount: "1.0000000",
      currency: "USDC",
      href: txHref(hashOf("a")),
    });
  });

  it("adds dollars and XLM up apart, without rounding errors", () => {
    const state = run(
      linkedState(),
      arrived({ id: "1", amount: "0.1000000" }),
      arrived({ id: "2", amount: "0.2000000" }),
      arrived({ id: "3", amount: "3.0000001", currency: "XLM" }),
    );
    expect(state.incoming.totals).toEqual({ USDC: 3_000_000, XLM: 30_000_001 });
  });

  it("shows the payer's words as plain text", () => {
    const state = run(
      linkedState(),
      arrived({ memo: "Lunch\u202E \u0007today", from: addressOf("payer") }),
    );
    const [item] = state.incoming.items;
    expect(item?.note).toBe("Lunch today");
    expect(state.activity[0]).toMatchObject({ note: "Lunch today" });
    const other = run(linkedState(), arrived());
    expect(other.incoming.items[0]?.note).toBeNull();
  });

  it("does not say that a payment from an earlier visit came in just now", () => {
    // Somebody who opens their wallet again gets what arrived since the number was linked.
    const state = run(linkedState(), arrived({ at: iso(NOW - 2 * DAY) }));
    expect(state.incoming.items[0]?.at).toBe(iso(NOW - 2 * DAY));
    const justNow = state.activity.filter((item) => item.kind === "received" && item.at === NOW);
    expect(justNow).toEqual([]);
  });

  it("is dropped when no number of the person's is there", () => {
    const start = createInitialState();
    expect(run(start, arrived())).toBe(start);
    // A payment that was on its way when the number was turned off still counts.
    expect(run(unlinkedState(), arrived()).incoming.items).toHaveLength(1);
  });

  it("keeps the last fifty", () => {
    const many = Array.from({ length: 60 }, (_, i) => arrived({ id: String(i) }));
    const state = run(linkedState(), ...many);
    expect(state.incoming.items).toHaveLength(50);
    expect(state.incoming.items[0]?.id).toBe("59");
    // The total still counts all of them.
    expect(state.incoming.totals.USDC).toBe(60 * 10_000_000);
  });

  it("says whether it is watching, asking now and then, or cut off", () => {
    const watcher = (...events: Event[]) => run(linkedState(), ...events).incoming.watcher;
    expect(watcher()).toBe("idle");
    expect(watcher({ type: "WATCHER_STATUS", status: "live" })).toBe("live");
    expect(watcher({ type: "WATCHER_STATUS", status: "offline" })).toBe("offline");
    // A payment that came in shows that the connection is back.
    expect(watcher({ type: "WATCHER_STATUS", status: "offline" }, arrived())).toBe("polling");
    expect(watcher({ type: "WATCHER_STATUS", status: "polling" }, arrived({}, "stream"))).toBe(
      "live",
    );
    const live = run(linkedState(), { type: "WATCHER_STATUS", status: "live" });
    expect(run(live, { type: "WATCHER_STATUS", status: "live" })).toBe(live);
  });
});

describe("the Activity list", () => {
  it("has the newest first, gives every line its own name, and keeps fifty", () => {
    const many = Array.from({ length: 60 }, (_, i) =>
      arrived({ id: String(i), amount: String(i) }),
    );
    const { activity } = run(linkedState(), ...many);
    expect(activity).toHaveLength(50);
    expect(activity[0]).toMatchObject({ kind: "received", amount: "59" });
    expect(new Set(activity.map((item) => item.id)).size).toBe(50);
  });

  it("tells the story of a whole visit, and goes on after starting over", () => {
    const paid = run(
      lookedUp(linkedState()),
      { type: "REVIEW", now: NOW },
      { type: "SEND_CONFIRMED" },
      { type: "SEND_SUCCEEDED", hash: hashOf("b"), href: txHref(hashOf("b")), at: NOW },
      { type: "TRAY_CLOSED" },
      arrived(),
      { type: "UNLINK_REQUESTED" },
      { type: "UNLINK_DONE", unlinkedAt: iso(NOW), at: NOW },
    );
    // They paid their own number from our test wallet, and that is the money that arrived.
    expect(paid.activity.map((item) => item.kind)).toEqual(["unlinked", "received", "linked"]);
    const next = run(paid, { type: "START_OVER" });
    expect(next.activity).toBe(paid.activity);
    expect(next.nextId).toBe(paid.nextId);
  });

  it("tells of a payment once, also when the same wallet is opened again", () => {
    const paid = run(linkedState(PASSKEY), arrived(), { type: "START_OVER" });
    const { claim } = linkedState(PASSKEY).mine as Extract<State["mine"], { kind: "linked" }>;
    const back = run(
      paid,
      { type: "SETUP_STARTED", how: "passkey" },
      { type: "SETUP_DONE", ...claim, restored: true, at: NOW },
      // The number's payments are read from the start.
      arrived(),
      arrived({ id: "2" }),
    );
    expect(back.incoming.items).toHaveLength(2);
    expect(back.activity.filter(({ kind }) => kind === "received")).toHaveLength(2);
  });
});

describe("payments that repeat", () => {
  const order = (id: string, number: string | null = null) => standingOrder({ id, number });
  const made = run(linkedState(), { type: "ORDER_MADE", order: order("1", OWN) });

  it("keep the number that was known when they were made", () => {
    // The ledger has no phone numbers, so a list read from it has none either.
    const state = run(made, {
      type: "ORDERS_READ",
      orders: [{ ...order("1"), left: 4 }, order("2")],
    });
    expect(state.orders.map(({ id, number, left }) => ({ id, number, left }))).toEqual([
      { id: "1", number: OWN, left: 4 },
      { id: "2", number: null, left: 5 },
    ]);
  });

  const ended = (id: string): Event => ({
    type: "ORDER_STOPPED",
    id,
    href: txHref(hashOf("c")),
    at: NOW,
  });

  it("are gone from the list only once Stellar has ended them", () => {
    const stopping = run(made, { type: "ORDER_STOP_REQUESTED", id: "1" });
    expect(stopping.orders).toEqual([{ ...order("1", OWN), stopping: true }]);
    expect(run(stopping, ended("1")).orders).toEqual([]);
  });

  it("say so when they could not be ended, until the next try", () => {
    const asked: Event = { type: "ORDER_STOP_REQUESTED", id: "1" };
    const failed = run(made, asked, { type: "ORDER_STOP_FAILED", id: "1" });
    expect(failed.orders).toEqual([{ ...order("1", OWN), notStopped: true }]);
    // The list is read again every minute, and the person may look at it only then.
    const read = run(failed, { type: "ORDERS_READ", orders: [order("1")] });
    expect(read.orders[0]).toMatchObject({ stopping: false, notStopped: true });
    expect(run(read, asked).orders[0]).toMatchObject({ stopping: true, notStopped: false });
  });

  it("stay until the answer is here, also when the list has lost them already", () => {
    const two = run(made, { type: "ORDERS_READ", orders: [order("1"), order("2")] });
    const read = run(
      two,
      { type: "ORDER_STOP_REQUESTED", id: "1" },
      { type: "ORDERS_READ", orders: [order("2")] },
    );
    expect(read.orders.map(({ id, stopping }) => [id, stopping])).toEqual([
      ["1", true],
      ["2", false],
    ]);
    const stopped = run(read, ended("1"));
    expect(stopped.orders.map(({ id }) => id)).toEqual(["2"]);
    expect(stopped.activity[0]).toMatchObject({ kind: "stopped" });
    // One that nobody is stopping goes with the list.
    expect(run(two, { type: "ORDERS_READ", orders: [order("2")] }).orders).toHaveLength(1);
  });

  it("are listed once when the list was read before the app heard of its own", () => {
    const early = run(linkedState(), { type: "ORDERS_READ", orders: [order("1"), order("2")] });
    const both = run(early, { type: "ORDER_MADE", order: order("1", OWN) });
    expect(both.orders.map(({ id, number }) => [id, number])).toEqual([
      ["1", OWN],
      ["2", null],
    ]);
  });

  it("leave a line in Activity when they were ended, and one only", () => {
    const stopped = run(made, ended("1"));
    expect(stopped.activity[0]).toMatchObject({
      kind: "stopped",
      amount: order("1").amount,
      currency: order("1").currency,
      href: txHref(hashOf("c")),
    });
    expect(run(stopped, ended("1"))).toBe(stopped);
  });

  it("stay marked as being stopped while the list is read again", () => {
    const state = run(
      made,
      { type: "ORDER_STOP_REQUESTED", id: "1" },
      { type: "ORDERS_READ", orders: [order("1")] },
    );
    expect(state.orders[0]).toMatchObject({ number: OWN, stopping: true });
  });

  it("learn how their numbers stand a moment after they were read", () => {
    const over = { state: "ended" } as const;
    const read: Event = { type: "ORDERS_READ", orders: [order("1"), order("2")] };
    const known = run(made, read, { type: "ORDER_LINKS_READ", links: { "1": over } });
    expect(known.orders.map(({ link }) => link)).toEqual([over, null]);
    // The next read of the list knows nothing about that. What was known stays until it has
    // been asked for again, so no sentence comes and goes.
    expect(run(known, read).orders.map(({ link }) => link)).toEqual([over, null]);
    // One that was ended meanwhile does not come back with it.
    const stopped = run(known, ended("1"));
    const late = run(stopped, { type: "ORDER_LINKS_READ", links: { "1": over } });
    expect(late.orders.map(({ id }) => id)).toEqual(["2"]);
  });
});

describe("the guide", () => {
  it("ticks each thing once, and only for a real result", () => {
    const state = linkedState();
    expect(state.guide.done).toEqual({
      link: true,
      receive: false,
      move: false,
      again: false,
      unlink: false,
      blocked: false,
    });
    const paid = run(state, arrived());
    expect(paid.guide.done).toMatchObject({ link: true, receive: true, move: false });
    expect(run(paid, arrived({ id: "2" })).guide).toBe(paid.guide);
  });

  it("remembers which step was on the screen, until it starts again", () => {
    expect(linkedState().guide.seen).toBeNull();
    const seen = run(linkedState(), { type: "GUIDE_SEEN", step: "receive" });
    expect(seen.guide.seen).toBe("receive");
    expect(run(seen, arrived()).guide.seen).toBe("receive");
    expect(run(seen, { type: "GUIDE_RESTARTED" }).guide.seen).toBeNull();
  });

  it("can be put away and brought back", () => {
    const hidden = run(linkedState(), { type: "GUIDE_HIDDEN" });
    expect(hidden.guide.hidden).toBe(true);
    expect(hidden.guide.done.link).toBe(true);
    expect(run(hidden, { type: "GUIDE_SHOWN" }).guide.hidden).toBe(false);
  });

  it("starts again with what is still true: the number that is linked", () => {
    const paid = run(linkedState(), arrived());
    expect(run(paid, { type: "GUIDE_RESTARTED" }).guide.done).toMatchObject({
      link: true,
      receive: false,
    });
    expect(run(unlinkedState(), { type: "GUIDE_RESTARTED" }).guide.done).toMatchObject({
      link: false,
      unlink: false,
    });
    const moving = run(linkedState(), { type: "MOVE_REQUESTED", to: null });
    expect(run(moving, { type: "GUIDE_RESTARTED" })).toBe(moving);
  });
});

describe("what is read from the network", () => {
  it("is kept as it is: the balance and the rates", () => {
    const rates = { at: iso(NOW), dollarsPer: { XLM: 0.1, TRY: 0.02 } };
    const state = run(
      createInitialState(),
      { type: "BALANCE_READ", balance: { USDC: 20, XLM: 100 } },
      { type: "RATES_READ", rates },
    );
    expect(state).toMatchObject({ balance: { USDC: 20, XLM: 100 }, rates });
    expect(run(state, { type: "BALANCE_READ", balance: null }).balance).toBeNull();
  });
});
