/** What the app starts with. Read once, when it opens, before anything is drawn. */
import { readSaved } from "./device";
import { createInitialState, reducer, type State, type Tab } from "./machine";

/**
 * The tab that the address names, and the wallet that was made on this device before: somebody who
 * has one is greeted with it at once, and never sees the first screen first. If they choose to
 * start again without it, nothing asks the device a second time.
 */
export function startingState(tab: Tab): State {
  const start: State = { ...createInitialState(), tab };
  return readSaved() ? reducer(start, { type: "SAVED_WALLET_FOUND" }) : start;
}
