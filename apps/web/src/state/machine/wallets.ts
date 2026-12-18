/** The person's own wallets: finding them, asking them for access, and which one pays. */
import type { Event } from "./events";
import type { State, Wallets } from "./types";

export function walletsStep(state: State, event: Event): State {
  const { wallets } = state;
  const set = (change: Partial<Wallets>): State => ({
    ...state,
    wallets: { ...wallets, ...change },
  });
  switch (event.type) {
    case "SOURCE_CHOSEN":
      // It can change only while nothing is being reviewed or sent, to a wallet that is there.
      if (state.pay.tray.kind !== "closed" || wallets.source === event.source) return state;
      if (event.source === "own" && !wallets.connected) return state;
      if (event.source === "passkey" && !wallets.passkey) return state;
      return set({ source: event.source });
    case "WALLET_SEARCH_STARTED":
      return set({ search: { status: "looking" }, ask: { status: "idle" } });
    case "WALLET_SEARCH_DONE":
      return wallets.search.status === "looking"
        ? set({ search: { status: "done", wallets: event.wallets } })
        : state;
    case "WALLET_SEARCH_FAILED":
      return wallets.search.status === "looking" ? set({ search: { status: "failed" } }) : state;
    case "WALLET_ASK_STARTED":
      return set({ ask: { status: "asking", wallet: event.wallet } });
    case "WALLET_CONNECTED": {
      // The person may have left while the wallet was deciding: then nothing changes.
      const { ask } = wallets;
      if (ask.status !== "asking" || ask.wallet.id !== event.wallet.id) return state;
      return set({
        // A wallet connected to hold a number does not become the one that pays.
        source: event.purpose === "pay" ? "own" : wallets.source,
        connected: event.wallet,
        ask: { status: "idle" },
      });
    }
    case "WALLET_ASK_FAILED": {
      const { ask } = wallets;
      if (ask.status !== "asking" || ask.wallet.id !== event.wallet.id) return state;
      return set({ ask: { status: "failed", wallet: event.wallet, reason: event.reason } });
    }
    case "WALLET_ASK_LEFT":
      return wallets.ask.status === "idle" ? state : set({ ask: { status: "idle" } });
    default:
      return state;
  }
}
