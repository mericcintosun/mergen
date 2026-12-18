/**
 * Gets things ready as soon as the app is open. Makes the test wallets: that takes the network a
 * few seconds and does not depend on what the person does next. Nothing is shown and nothing is
 * linked: if it does not work, the first button that needs them tries again and says so.
 *
 * Only for a page somebody is looking at: a tab opened in the background waits until it is.
 */
import { useEffect } from "react";
import { useMergen } from "@/state/store";

/** Lets the first screen settle before any work starts behind it. */
const DELAY_MS = 600;

export function useWarmUp() {
  const { state, actions } = useMergen();
  const untouched = state.guest.phase === "idle";

  useEffect(() => {
    if (!untouched) return;
    let timer: number | undefined;
    const start = () => {
      if (document.visibilityState !== "visible") return;
      document.removeEventListener("visibilitychange", start);
      timer = window.setTimeout(actions.prepareWallets, DELAY_MS);
    };
    document.addEventListener("visibilitychange", start);
    start();
    return () => {
      document.removeEventListener("visibilitychange", start);
      window.clearTimeout(timer);
    };
  }, [untouched, actions]);
}
