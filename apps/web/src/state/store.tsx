/**
 * React binding for the state: MergenProvider and useMergen().
 *
 * Screens read `state` and call `actions`; they never call the SDK directly. The state is held
 * in a small in-memory store, so the async effects always read the current one. Watchers,
 * pollers and the lookup timer are cleaned up when the provider unmounts.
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
import { createActions, type MergenActions } from "./actions";
import type { EffectContext, Effects, Sdk } from "./effects";
import { effectsLater } from "./effects-later";
import {
  claimOf,
  createInitialState,
  linkedSince,
  reducer,
  type Event,
  type State,
} from "./machine";
import type { PasskeyKit } from "./wallets/passkey";
import type { WalletKit } from "./wallets/types";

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

export const LOOKUP_DEBOUNCE_MS = 250;
export const POLL_INTERVAL_MS = 4_000;

/** Looks a complete number up, a moment after the last key, while Pay is open. */
function useLookup(state: State, effects: Effects) {
  const { lookup } = state.pay;
  const seq = lookup.status === "looking" ? lookup.seq : null;
  const e164 = lookup.status === "looking" ? lookup.e164 : null;
  useEffect(() => {
    if (state.tab !== "pay" || seq === null || e164 === null) return;
    const timer = setTimeout(() => void effects.lookup(seq, e164), LOOKUP_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [effects, state.tab, seq, e164]);
}

/** Watches for money while a number leads to one of the person's wallets. */
function useIncoming(state: State, effects: Effects, dispatch: MergenStore["dispatch"]) {
  const record = claimOf(state.mine)?.record;
  const owner = record?.owner ?? null;
  const since = record ? linkedSince(record) : null;
  useEffect(() => {
    if (!owner || since === null) return;
    const stop = effects.startWatcher(owner);
    // In the browser the stream can stay open without delivering a payment, so the stream
    // alone is not enough. The reducer drops a payment it has already seen.
    void effects.pollOnce(owner, since);
    const timer = setInterval(() => void effects.pollOnce(owner, since), POLL_INTERVAL_MS);
    return () => {
      stop();
      clearInterval(timer);
      dispatch({ type: "WATCHER_STATUS", status: "idle" });
    };
  }, [effects, dispatch, owner, since]);
}

/** Reads the balance when the wallet or the link changes, and after every payment that arrives. */
function useBalance(state: State, effects: Effects) {
  const claim = claimOf(state.mine);
  const account = claim?.record.owner ?? state.wallets.passkey?.address ?? null;
  // A new number in the same wallet starts with a balance that nobody has read, and keeping one
  // for longer costs a fee.
  const since = claim?.record.claimedAt ?? null;
  const last = state.incoming.lastArrivedId;
  useEffect(() => {
    if (account) void effects.readBalance();
  }, [effects, account, since, last]);
}

const RATES_EVERY_MS = 5 * 60_000;
const ORDERS_EVERY_MS = 60_000;

/** The live rates, and the payments that repeat. */
function useWorld(state: State, effects: Effects) {
  useEffect(() => {
    void effects.readRates();
    const timer = setInterval(() => void effects.readRates(), RATES_EVERY_MS);
    return () => clearInterval(timer);
  }, [effects]);

  const open = state.wallets.passkey?.address ?? null;
  useEffect(() => {
    if (!open) return;
    void effects.readOrders();
    const timer = setInterval(() => void effects.readOrders(), ORDERS_EVERY_MS);
    return () => clearInterval(timer);
  }, [effects, open]);
}

const MergenStateContext = createContext<{ state: State; actions: MergenActions } | null>(null);

export interface MergenProviderProps {
  children: ReactNode;
  /** Overrides for tests. */
  config?: Config;
  sdk?: Partial<Sdk>;
  initialState?: State;
  wallets?: () => Promise<WalletKit>;
  passkeys?: PasskeyKit;
  prover?: EffectContext["prover"];
  /** How the flows are made. A test has their code at hand and does not wait for it. */
  makeEffects?: (ctx: EffectContext, onMissing: (error: unknown) => void) => Effects;
}

export function MergenProvider({
  children,
  config = appConfig,
  sdk,
  initialState = createInitialState(),
  wallets,
  passkeys,
  prover,
  makeEffects = effectsLater,
}: MergenProviderProps) {
  const [missing, setMissing] = useState<unknown>(null);
  const [{ store, effects, actions }] = useState(() => {
    // Known from the settings, so the first screen has the right buttons from its first moment.
    const telegram = config.directory.telegram?.contractId ?? null;
    const practice = config.directory.practice?.contractId ?? null;
    const store = createMergenStore({ ...initialState, telegram, practice });
    const { dispatch, getState } = store;
    const ctx = { dispatch, getState, config, sdk, wallets, passkeys, prover };
    const effects = makeEffects(ctx, setMissing);
    return { store, effects, actions: createActions(store, effects) };
  });
  // Without them no button works. The error screen says so and offers to load the page again.
  if (missing) throw missing;
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);

  useLookup(state, effects);
  useIncoming(state, effects, store.dispatch);
  useBalance(state, effects);
  useWorld(state, effects);

  const ctx = useMemo(() => ({ state, actions }), [state, actions]);
  return <MergenStateContext.Provider value={ctx}>{children}</MergenStateContext.Provider>;
}

/** The current state and every action. Use inside MergenProvider. */
export function useMergen(): { state: State; actions: MergenActions } {
  const ctx = useContext(MergenStateContext);
  if (!ctx) throw new Error("useMergen must be used inside MergenProvider");
  return ctx;
}
