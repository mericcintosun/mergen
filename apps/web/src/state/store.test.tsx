// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Config } from "@/lib/config";
import type { MergenActions } from "./actions";
import { createEffects } from "./effects";
import type { State } from "./machine";
import {
  LOOKUP_DEBOUNCE_MS,
  MergenProvider,
  POLL_INTERVAL_MS,
  createMergenStore,
  useMergen,
} from "./store";
import {
  DAY,
  FRIEND,
  NOW,
  OWN,
  PASSKEY,
  PRACTICE,
  TEST,
  addressOf,
  config,
  fakePasskeys,
  fakeSdk,
  fakeWallets,
  hashOf,
  iso,
  linkedState,
  practising,
  recordView,
} from "./test-kit";

// React's act() asks for this flag when no test library sets it.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let now: { state: State; actions: MergenActions };
let sdk: ReturnType<typeof fakeSdk>;
let effects: ReturnType<typeof createEffects>;

function Screen() {
  now = useMergen();
  return null;
}

/** A page with the provider on it, as main.tsx makes it, and nothing of the real world. */
async function open(initialState?: State, over: Partial<Config> = {}) {
  sdk = fakeSdk();
  const page = createRoot(document.createElement("div"));
  root = page;
  await act(async () => {
    page.render(
      <MergenProvider
        config={{ ...config, ...over }}
        sdk={sdk}
        initialState={initialState}
        passkeys={fakePasskeys()}
        wallets={async () => fakeWallets()}
        makeEffects={(ctx) => (effects = createEffects(ctx))}
      >
        <Screen />
      </MergenProvider>,
    );
  });
}
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({})),
  );
});
afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("looking a number up", () => {
  it("waits until the person stops typing, and asks once", async () => {
    await open();
    await act(async () => now.actions.changeTab("pay"));
    await pass(LOOKUP_DEBOUNCE_MS);
    vi.mocked(sdk.resolvePhone).mockClear();

    for (const digit of FRIEND.slice(3)) {
      await act(async () => now.actions.keypadDigit(digit));
      await pass(LOOKUP_DEBOUNCE_MS / 2);
    }
    expect(sdk.resolvePhone).not.toHaveBeenCalled();
    await pass(LOOKUP_DEBOUNCE_MS / 2);
    expect(sdk.resolvePhone).toHaveBeenCalledExactlyOnceWith(FRIEND, expect.anything());
    expect(now.state.pay.lookup.status).toBe("done");
  });

  it("asks nothing while nobody looks at Pay", async () => {
    await open();
    await pass(10_000);
    expect(now.state.pay.lookup.status).toBe("looking");
    expect(sdk.resolvePhone).not.toHaveBeenCalled();
  });
});

describe("watching the wallet behind the number", () => {
  it("listens, and asks every few seconds, for as long as there is a number", async () => {
    const stop = vi.fn();
    await open();
    vi.mocked(sdk.watchPayments).mockReturnValue(stop);
    expect(sdk.watchPayments).not.toHaveBeenCalled();

    await act(async () => now.actions.start("passkey"));
    await pass(0);
    expect(now.state.mine.kind).toBe("linked");
    expect(sdk.watchPayments).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ account: PASSKEY.address }),
    );
    expect(sdk.recentIncomingPayments).toHaveBeenCalledTimes(1);
    await pass(2 * POLL_INTERVAL_MS);
    expect(sdk.recentIncomingPayments).toHaveBeenCalledTimes(3);

    await act(async () => now.actions.startOver());
    expect(stop).toHaveBeenCalledTimes(1);
    expect(now.state.incoming.watcher).toBe("idle");
    await pass(2 * POLL_INTERVAL_MS);
    expect(sdk.recentIncomingPayments).toHaveBeenCalledTimes(3);
  });

  it("follows the number to its new wallet", async () => {
    await open(linkedState(PASSKEY));
    await act(async () => now.actions.moveTo("test"));
    await pass(0);
    const accounts = vi.mocked(sdk.watchPayments).mock.calls.map(([options]) => options.account);
    expect(accounts).toEqual([PASSKEY.address, addressOf("owner")]);
  });

  it("goes on without a pause when the number is kept for longer", async () => {
    await open(linkedState(PASSKEY));
    const longer = { owner: PASSKEY.address, claimedAt: iso(NOW), expiresAt: iso(NOW + 99 * DAY) };
    const record = recordView(longer);
    vi.mocked(sdk.claimDemoNumber).mockResolvedValue({ ok: true, number: OWN, record });
    await act(async () => now.actions.keepNumber());
    await pass(0);
    expect(now.state.mine).toMatchObject({ kept: true, claim: { record: longer } });
    expect(sdk.watchPayments).toHaveBeenCalledTimes(1);
    // It cost a fee, so what is in the wallet is read again.
    expect(sdk.readBalances).toHaveBeenCalledTimes(2);
  });

  it("reads the balance at the start and after every payment that arrives", async () => {
    await open(linkedState(PASSKEY));
    expect(sdk.readBalances).toHaveBeenCalledTimes(1);
    expect(now.state.balance).toEqual({ USDC: 20, XLM: 100 });
    vi.mocked(sdk.recentIncomingPayments).mockResolvedValueOnce([
      {
        id: "1",
        hash: hashOf("a"),
        from: addressOf("stranger"),
        amount: "1.0000000",
        asset: "USDC",
        at: recordView().claimedAt,
        memo: null,
      },
    ]);
    await pass(POLL_INTERVAL_MS);
    expect(now.state.incoming.items).toHaveLength(1);
    expect(sdk.readBalances).toHaveBeenCalledTimes(2);
  });
});

describe("the balance once the number is off", () => {
  it("is still that of the wallet it led to, which the screen names", async () => {
    await open(linkedState(PASSKEY));
    await act(async () => now.actions.moveTo("test"));
    await pass(0);
    await act(async () => now.actions.unlink());
    await pass(0);
    expect(now.state.mine).toMatchObject({ kind: "unlinked", claim: { wallet: TEST } });
    vi.mocked(sdk.readBalances).mockClear();
    // The person pays from their own wallet, and what is left is read again.
    await act(async () => effects.readBalance());
    expect(sdk.readBalances).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ account: addressOf("owner") }),
    );
  });
});

describe("the balance of a wallet that gets another number", () => {
  it("is read again, although the wallet is the same", async () => {
    await open(linkedState(PASSKEY));
    expect(now.state.balance).not.toBeNull();
    await act(async () => now.actions.unlink());
    await act(async () => now.actions.start("passkey"));
    await pass(0);
    expect(now.state.mine.kind).toBe("linked");
    expect(now.state.balance).toEqual({ USDC: 20, XLM: 100 });
  });
});

describe("what the whole app needs", () => {
  it("reads the rates now and every five minutes, and asks our services nothing else", async () => {
    await open();
    expect(sdk.fetchRates).toHaveBeenCalledTimes(1);
    await pass(5 * 60_000);
    expect(sdk.fetchRates).toHaveBeenCalledTimes(2);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("knows from its settings whether people can use a number of their own", async () => {
    await open();
    expect(now.state.telegram).toBe("C-TELEGRAM");
    // The sandbox has no practice login, and the public site has one.
    expect(now.state.practice).toBeNull();
    await open(undefined, practising);
    expect(now.state).toMatchObject({ telegram: "C-TELEGRAM", practice: PRACTICE });
  });

  it("reads the payments that repeat each minute while the wallet made here is open", async () => {
    await open(linkedState(TEST));
    await pass(60_000);
    expect(sdk.readOrders).not.toHaveBeenCalled();
    await act(async () => now.actions.moveTo("passkey"));
    await pass(0);
    expect(sdk.readOrders).toHaveBeenCalledTimes(1);
    await pass(60_000);
    expect(sdk.readOrders).toHaveBeenCalledTimes(2);
  });
});

describe("the store itself", () => {
  it("tells its listeners only when something changed", () => {
    const store = createMergenStore();
    const listener = vi.fn();
    const leave = store.subscribe(listener);
    store.dispatch({ type: "TAB_CHANGED", tab: "mine" });
    expect(listener).not.toHaveBeenCalled();
    store.dispatch({ type: "TAB_CHANGED", tab: "pay" });
    expect(listener).toHaveBeenCalledTimes(1);
    leave();
    store.dispatch({ type: "TAB_CHANGED", tab: "mine" });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
