/** Small steps that more than one part of the reducer takes. */
import type {
  ActivityItem,
  Claim,
  GuideStep,
  Mine,
  NewActivity,
  State,
  Tray,
  Trial,
} from "./types";

const ACTIVITY_LIMIT = 50;

/** Puts one item at the top of the Activity list. */
export function record(state: State, at: number, item: NewActivity): State {
  const entry = { ...item, id: state.nextId, at } as ActivityItem;
  return {
    ...state,
    nextId: state.nextId + 1,
    activity: [entry, ...state.activity].slice(0, ACTIVITY_LIMIT),
  };
}

/** Ticks one line of the guide. Only a real result does. */
export function tick(state: State, step: GuideStep): State {
  if (state.guide.done[step]) return state;
  return { ...state, guide: { ...state.guide, done: { ...state.guide.done, [step]: true } } };
}

export function setTray(state: State, tray: Tray): State {
  return { ...state, pay: { ...state.pay, tray } };
}

/** A payment on its way cannot be left, changed or covered by something else. */
export const isSending = (state: State): boolean => state.pay.tray.kind === "sending";

/** One of the two payments after a change of wallets, before anybody asked for it. */
export const NOT_SENT: Trial = { status: "waiting", href: null };

/** One of the two payments after a change of wallets is on its way. */
export const isTrying = ({ guide }: State): boolean =>
  guide.afterMove?.old?.status === "sending" || guide.afterMove?.fresh.status === "sending";

/** The number the person has, or just turned off, with its wallet. */
export function claimOf(mine: Mine): Claim | null {
  switch (mine.kind) {
    case "linked":
    case "keeping":
    case "moving":
    case "unlinking":
    case "unlinked":
      return mine.claim;
    default:
      return null;
  }
}

/** Whether this is the person's own number, which they have turned off. */
export const isTurnedOff = ({ mine }: State, e164: string): boolean =>
  mine.kind === "unlinked" && mine.claim.number === e164;

/** Something about the person's number is being written to Stellar right now. */
export const isChanging = (mine: Mine): boolean =>
  mine.kind === "keeping" ||
  mine.kind === "moving" ||
  mine.kind === "unlinking" ||
  (mine.kind === "setup" && mine.error === null) ||
  (mine.kind === "locked" && mine.opening) ||
  (mine.kind === "recall" && mine.checking);
