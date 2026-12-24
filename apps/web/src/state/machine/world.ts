/** What the app reads from the network, and the guide. */
import { toUnits } from "../money";
import { receivedNote } from "../note";
import type { Event } from "./events";
import { DEFAULT_AMOUNT, freshGuide } from "./initial";
import { NOT_SENT, claimOf, isChanging, isSending, isTrying, record, tick } from "./shared";
import type { AfterMove, IncomingItem, StandingOrder, State, Trial } from "./types";

const INCOMING_LIMIT = 50;

export function worldStep(state: State, event: Event): State {
  switch (event.type) {
    case "TAB_CHANGED":
      return state.tab === event.tab || isSending(state) ? state : { ...state, tab: event.tab };
    case "BALANCE_READ":
      return { ...state, balance: event.balance };
    case "WATCHER_STATUS":
      if (state.incoming.watcher === event.status) return state;
      return { ...state, incoming: { ...state.incoming, watcher: event.status } };
    case "PAYMENT_ARRIVED":
      return arrived(state, event);

    /* ----- payments that repeat */
    case "ORDERS_READ": {
      // The ledger has no phone numbers: the ones made in this visit keep theirs.
      // What was known about a number stays until it has been read again, a moment later.
      const known = new Map(state.orders.map((order) => [order.id, order]));
      const orders = event.orders.map((order): StandingOrder => {
        const before = known.get(order.id);
        return {
          ...order,
          number: order.number ?? before?.number ?? null,
          link: order.link ?? before?.link ?? null,
          stopping: before?.stopping ?? order.stopping,
          notStopped: before?.notStopped ?? order.notStopped,
        };
      });
      // One that is being stopped is still being stopped, whatever was read meanwhile. It can be
      // gone from Stellar before the answer is here, and only the answer says what became of it.
      state.orders.forEach((order, at) => {
        if (order.stopping && !orders.some(({ id }) => id === order.id))
          orders.splice(at, 0, order);
      });
      return { ...state, orders };
    }
    case "ORDER_LINKS_READ": {
      const { links } = event;
      const orders = state.orders.map((o) => (links[o.id] ? { ...o, link: links[o.id]! } : o));
      return { ...state, orders };
    }
    case "ORDER_STOP_REQUESTED":
    case "ORDER_STOP_FAILED": {
      const stopping = event.type === "ORDER_STOP_REQUESTED";
      const how = { stopping, notStopped: !stopping };
      const orders = state.orders.map((o) => (o.id === event.id ? { ...o, ...how } : o));
      return { ...state, orders };
    }
    case "ORDER_STOPPED": {
      const order = state.orders.find(({ id }) => id === event.id);
      if (!order) return state;
      const next = { ...state, orders: state.orders.filter((other) => other !== order) };
      const { amount, currency } = order;
      // Its own row is gone. This one says what became of it.
      return record(next, event.at, { kind: "stopped", amount, currency, href: event.href });
    }

    /* ----- the guide */
    case "AFTER_MOVE_REQUESTED": {
      if (state.mine.kind !== "linked" || isTrying(state)) return state;
      // One that has its answer keeps it: only what did not work is tried again.
      const afterMove = state.guide.afterMove ?? { old: null, fresh: NOT_SENT };
      const { old, fresh } = afterMove;
      const which = old && old.status !== "stopped" ? "old" : "fresh";
      if (which === "fresh" && fresh.status === "arrived") return state;
      const next = { ...state, guide: { ...state.guide, afterMove } };
      return withTrial(next, which, { status: "sending", href: null });
    }
    case "AFTER_MOVE_RESULT": {
      const { which, trial, at } = event;
      let next = withTrial(state, which, trial);
      if (next === state) return state;
      if (which === "old" && trial.status === "stopped")
        next = record(next, at, { kind: "refused", dollars: DEFAULT_AMOUNT, href: trial.href });
      const trials = next.guide.afterMove;
      const seen =
        trials?.fresh.status === "arrived" && (!trials.old || trials.old.status === "stopped");
      return seen ? tick(next, "again") : next;
    }
    case "GUIDE_SEEN":
      return { ...state, guide: { ...state.guide, seen: event.step } };
    case "GUIDE_HIDDEN":
      return { ...state, guide: { ...state.guide, hidden: true } };
    case "GUIDE_SHOWN":
      return { ...state, guide: { ...state.guide, hidden: false } };
    case "GUIDE_RESTARTED": {
      if (isSending(state) || isChanging(state.mine) || isTrying(state)) return state;
      const fresh = freshGuide();
      const link = state.mine.kind === "linked";
      return { ...state, guide: { ...fresh, done: { ...fresh.done, link } } };
    }
    default:
      return state;
  }
}

function withTrial(state: State, which: keyof AfterMove, trial: Trial): State {
  const { guide } = state;
  if (!guide.afterMove) return state;
  return { ...state, guide: { ...guide, afterMove: { ...guide.afterMove, [which]: trial } } };
}

function arrived(state: State, event: Extract<Event, { type: "PAYMENT_ARRIVED" }>): State {
  if (!claimOf(state.mine)) return state;
  const { incoming } = state;
  const { memo, ...payment } = event.payment;
  if (incoming.items.some((item) => item.id === payment.id)) return state;
  const item: IncomingItem = {
    ...payment,
    href: event.href,
    note: receivedNote(memo),
  };
  const { currency, amount, note, href } = item;
  const polled = incoming.watcher === "offline" ? "polling" : incoming.watcher;
  const next: State = {
    ...state,
    incoming: {
      items: [item, ...incoming.items].slice(0, INCOMING_LIMIT),
      totals: { ...incoming.totals, [currency]: incoming.totals[currency] + toUnits(amount) },
      watcher: event.via === "stream" ? "live" : polled,
      lastArrivedId: item.id,
    },
  };
  const ticked = tick(next, "receive");
  // Somebody who starts over and opens the same wallet has it in Activity already.
  if (state.activity.some((item) => item.kind === "received" && item.payment === payment.id))
    return ticked;
  // Somebody who comes back reads what arrived while they were away: each has its own time.
  return record(ticked, Date.parse(payment.at) || event.at, {
    kind: "received",
    payment: payment.id,
    amount,
    currency,
    note,
    href,
  });
}
