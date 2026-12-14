/**
 * React binding for the Mergen state: MergenProvider and useMergen().
 *
 * Screens read `state` and call `actions`; they never call the SDK directly.
 * State is held in a small in-memory store (no persistence of any kind), so the
 * async effects always read the current state. Watchers, pollers and the lookup
 * timer are cleaned up when the provider unmounts.
 */
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { config as appConfig, type Config } from "@/lib/config";
import { createEffects, LOOKUP_DEBOUNCE_MS, POLL_INTERVAL_MS, type Sdk } from "./effects";
import {
  claimOf,
  createInitialState,
  MAX_AMOUNT,
  MIN_AMOUNT,
  reducer,
  type Event,
  type Source,
  type State,
  type Tab,
} from "./machine";
import { payTerms, type Currency } from "./money";
import { parsePasted, type CountryCode } from "./phone";
import type { WalletKit, WalletOption } from "./wallets";

/* ------------------------------------------------------------------ store */

export interface MergenStore {
  getState: () => State;
  dispatch: (event: Event) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createMergenStore(initial: State = createInitialState()): MergenStore {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    getState: () => state,
    dispatch: (event) => {
      const next = reducer(state, event);
      if (next === state) return;
      state = next;
      for (const l of listeners) l();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/* ---------------------------------------------------------------- actions */

export interface MergenActions {
  /** Makes the demo wallets ahead of time. Says nothing when it does not work. */
  prepareWallets: () => void;
  // My number
  /** Links a demo number to a demo wallet made in this tab. */
  takeNumber: () => void;
  /** Asks one of the person's wallets for access, then links a demo number to it. */
  linkWallet: (wallet: WalletOption) => void;
  retryClaim: () => void;
  /** Back to the first screen after linking did not work. */
  leaveClaim: () => void;
  /** Stops waiting for the person's wallet to approve a link or an unlink. */
  stopOwner: () => void;
  payOwnNumber: () => void;
  revoke: () => void;
  retryRevoke: () => void;
  payAgain: () => void;
  // navigation
  changeTab: (tab: Tab) => void;
  paySample: () => void;
  /** Back to the first screen with a fresh state. Keys already made stay in memory. */
  startOver: () => void;
  // Pay entry
  keypadDigit: (digit: string) => void;
  backspace: () => void;
  clear: () => void;
  paste: (text: string) => void;
  setCountry: (country: CountryCode) => void;
  setAmount: (amount: number) => void;
  incrementAmount: () => void;
  decrementAmount: () => void;
  /** Dollars or XLM. */
  setCurrency: (currency: Currency) => void;
  /** The note that travels with the payment. The reducer keeps it as short as it has to be. */
  setNote: (note: string) => void;
  review: () => void;
  // which wallet pays
  /** Pay from our test wallet, or from the person's own wallet once it is connected. */
  chooseSource: (source: Source) => void;
  /** Looks for Stellar wallets in this browser. */
  findWallets: () => void;
  /** Asks one wallet for access, then pays from it. */
  connectWallet: (wallet: WalletOption) => void;
  /** Stops waiting for a wallet that was asked for access. */
  leaveWalletAsk: () => void;
  // trays
  confirmSend: () => void;
  retrySend: () => void;
  /** Stops waiting for the person's wallet to approve. Nothing is sent. */
  stopWaiting: () => void;
  /** After the person's wallet could not pay: review the same payment from our test wallet. */
  payFromTestWallet: () => void;
  /** After dollars could not be sent: review the same payment in XLM. */
  payInXlm: () => void;
  cancel: () => void;
  done: () => void;
  payDifferentNumber: () => void;
  retryLookup: () => void;
  // the trail
  expandTrail: () => void;
  collapseTrail: () => void;
  hideTrail: () => void;
  showTrail: () => void;
  restartTrail: () => void;
}

function createActions(
  store: MergenStore,
  effects: ReturnType<typeof createEffects>,
): MergenActions {
  const { dispatch, getState } = store;
  return {
    prepareWallets: () => void effects.ensureGuestKeys(),
    takeNumber: () => {
      dispatch({ type: "TAKE_NUMBER" });
      void effects.claim();
    },
    linkWallet: (option) => {
      void effects.connectWallet(option, "link").then((wallet) => {
        if (!wallet) return;
        dispatch({ type: "TAKE_NUMBER", wallet });
        void effects.claim();
      });
    },
    retryClaim: () => {
      dispatch({ type: "CLAIM_RETRY" });
      void effects.claim();
    },
    leaveClaim: () => dispatch({ type: "CLAIM_LEFT" }),
    stopOwner: () => effects.stopOwner(),
    payOwnNumber: () => dispatch({ type: "PAY_OWN" }),
    revoke: () => {
      dispatch({ type: "REVOKE_REQUESTED" });
      void effects.revoke();
    },
    retryRevoke: () => {
      dispatch({ type: "REVOKE_RETRY" });
      void effects.revoke();
    },
    payAgain: () => dispatch({ type: "PAY_AGAIN" }),

    changeTab: (tab) => dispatch({ type: "TAB_CHANGED", tab }),
    paySample: () => dispatch({ type: "PAY_SAMPLE" }),
    startOver: () => dispatch({ type: "START_OVER" }),

    keypadDigit: (digit) => dispatch({ type: "KEYPAD_DIGIT", digit }),
    backspace: () => dispatch({ type: "KEYPAD_BACKSPACE" }),
    clear: () => dispatch({ type: "KEYPAD_CLEAR" }),
    paste: (text) => {
      const parsed = parsePasted(text, getState().pay.country);
      if (parsed)
        dispatch({ type: "ENTRY_PASTED", country: parsed.country, national: parsed.national });
    },
    setCountry: (country) => dispatch({ type: "COUNTRY_CHANGED", country }),
    setAmount: (amount) => dispatch({ type: "AMOUNT_CHANGED", amount }),
    incrementAmount: () =>
      dispatch({ type: "AMOUNT_CHANGED", amount: Math.min(MAX_AMOUNT, getState().pay.amount + 1) }),
    decrementAmount: () =>
      dispatch({ type: "AMOUNT_CHANGED", amount: Math.max(MIN_AMOUNT, getState().pay.amount - 1) }),
    setCurrency: (currency) => dispatch({ type: "CURRENCY_CHOSEN", currency }),
    setNote: (note) => dispatch({ type: "NOTE_CHANGED", note }),
    review: () => dispatch({ type: "REVIEW", now: Date.now() }),

    chooseSource: (source) => dispatch({ type: "SOURCE_CHOSEN", source }),
    findWallets: () => void effects.findWallets(),
    connectWallet: (wallet) => void effects.connectWallet(wallet, "pay"),
    leaveWalletAsk: () => effects.leaveWalletAsk(),

    confirmSend: () => {
      dispatch({ type: "SEND_CONFIRMED" });
      void effects.send();
    },
    retrySend: () => {
      dispatch({ type: "SEND_RETRY" });
      void effects.send();
    },
    stopWaiting: () => effects.stopWaiting(),
    payFromTestWallet: () => dispatch({ type: "SEND_FROM_TEST", now: Date.now() }),
    payInXlm: () => dispatch({ type: "SEND_IN_XLM" }),
    cancel: () => dispatch({ type: "TRAY_CLOSED" }),
    done: () => dispatch({ type: "TRAY_CLOSED" }),
    payDifferentNumber: () => dispatch({ type: "DIFFERENT_NUMBER" }),
    retryLookup: () => dispatch({ type: "LOOKUP_RETRY" }),

    expandTrail: () => dispatch({ type: "TRAIL_EXPANDED" }),
    collapseTrail: () => dispatch({ type: "TRAIL_COLLAPSED" }),
    hideTrail: () => dispatch({ type: "TRAIL_HIDDEN" }),
    showTrail: () => dispatch({ type: "TRAIL_SHOWN" }),
    restartTrail: () => dispatch({ type: "TRAIL_RESTARTED" }),
  };
}

/* --------------------------------------------------------------- provider */

interface Runtime {
  store: MergenStore;
  actions: MergenActions;
  effects: ReturnType<typeof createEffects>;
}

const MergenStateContext = createContext<{ state: State; actions: MergenActions } | null>(null);

export interface MergenProviderProps {
  children: ReactNode;
  /** Overrides for tests and stories. */
  config?: Config;
  sdk?: Partial<Sdk>;
  initialState?: State;
  /** Stands in for the code that talks to wallets (see effects.ts). */
  wallets?: () => Promise<WalletKit>;
}

export function MergenProvider({
  children,
  config = appConfig,
  sdk,
  initialState,
  wallets,
}: MergenProviderProps) {
  const [{ store, effects, actions }] = useState<Runtime>(() => {
    const store = createMergenStore(initialState ?? createInitialState(payTerms(config.pay)));
    const effects = createEffects({
      dispatch: store.dispatch,
      getState: store.getState,
      config,
      sdk,
      wallets,
    });
    return { store, effects, actions: createActions(store, effects) };
  });
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);

  // Lookup: on every complete number, debounced by 250 ms, while the Pay side is open.
  const lookup = state.pay.lookup;
  const lookupSeq = lookup.status === "looking" ? lookup.seq : null;
  const lookupE164 = lookup.status === "looking" ? lookup.e164 : null;
  useEffect(() => {
    if (state.tab !== "pay" || lookupSeq === null || lookupE164 === null) return;
    const timer = setTimeout(() => void effects.lookup(lookupSeq, lookupE164), LOOKUP_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [effects, state.tab, lookupSeq, lookupE164]);

  // Incoming payments: watch the owner account while a claim exists in this tab.
  const claim = claimOf(state.mine);
  const owner = claim?.record.owner ?? null;
  const claimKey = claim ? `${claim.record.identifier}:${claim.record.claimedAt}` : null;
  const claimedAt = claim?.record.claimedAt ?? null;
  useEffect(() => {
    if (!owner || claimKey === null) return;
    const stop = effects.startWatcher(owner);
    return () => {
      stop();
      store.dispatch({ type: "WATCHER_STATUS", status: "idle" });
    };
  }, [effects, store, owner, claimKey]);

  // Polling runs next to the stream while a claim exists, on both tabs. In the browser
  // build the SDK stream can stay open without delivering a payment, so the stream alone
  // is not enough. The reducer drops a payment it has already seen.
  useEffect(() => {
    if (!owner || claimedAt === null) return;
    void effects.pollOnce(owner, claimedAt);
    const timer = setInterval(() => void effects.pollOnce(owner, claimedAt), POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [effects, owner, claimedAt]);

  const ctx = useMemo(() => ({ state, actions }), [state, actions]);
  return <MergenStateContext.Provider value={ctx}>{children}</MergenStateContext.Provider>;
}

/** The current state and every user action. Use inside MergenProvider. */
export function useMergen(): { state: State; actions: MergenActions } {
  const ctx = useContext(MergenStateContext);
  if (!ctx) throw new Error("useMergen must be used inside MergenProvider");
  return ctx;
}
