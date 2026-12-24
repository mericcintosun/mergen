// @vitest-environment happy-dom
import { act } from "react";
import { MemoryRouter } from "react-router";
import { toast } from "sonner";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createInitialState, type NumberSource, type State } from "@/state/machine";
import {
  DAY,
  NOW,
  PASSKEY,
  TEST,
  addressOf,
  claimBy,
  hashOf,
  iso,
  linkedState,
  mineOf,
  practising,
  recordView,
  run,
} from "@/state/test-kit";
import type { Wallet } from "@/state/wallets/types";
import NumberScreen from "../number/number-screen";
import { leave, show, words } from "../test-screen";
import { AppMenu } from "./app-menu";
import { StartOverConfirm } from "./start-over-confirm";
import { useArrivalToast } from "./use-arrival-toast";
import { useWarmUp } from "./use-warm-up";

vi.mock("sonner", () => ({ toast: vi.fn() }));
vi.mock("@mergenpay/passkey/support", () => ({
  passkeySupport: async () => "yes",
  unlockMethod: () => "touch-id",
}));

afterEach(async () => {
  await leave();
  localStorage.clear();
  vi.clearAllMocks();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("a short word when money arrives", () => {
  function Toasts() {
    useArrivalToast();
    return null;
  }
  const payment = (id: string, at: number) => ({
    id,
    hash: hashOf("a"),
    from: addressOf("stranger"),
    amount: "5.0000000",
    asset: "USDC",
    at: iso(at),
    memo: null,
  });

  it("comes once for a payment that is new, and never for an old one", async () => {
    vi.useFakeTimers({ now: NOW });
    const state = linkedState();
    const page = await show(<Toasts />, {
      state,
      sdk: { recentIncomingPayments: async () => [payment("1", NOW - 2 * DAY)] },
    });
    // Somebody who comes back finds it in the list. It is not news.
    expect(page.state().incoming.items).toHaveLength(1);
    expect(toast).not.toHaveBeenCalled();

    vi.mocked(page.sdk.recentIncomingPayments).mockResolvedValue([payment("2", NOW)]);
    await act(() => vi.advanceTimersByTimeAsync(4_000));
    await act(() => vi.advanceTimersByTimeAsync(4_000));
    expect(page.state().incoming.items).toHaveLength(2);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(vi.mocked(toast).mock.calls[0]?.[0]).toContain("$5");
  });

  it("does not come again after a reload, for a payment that arrived just before it", async () => {
    vi.useFakeTimers({ now: NOW });
    // The wallet was opened again a moment ago: the first read finds what it received earlier.
    const page = await show(<Toasts />, {
      state: linkedState(),
      sdk: { recentIncomingPayments: async () => [payment("1", NOW - 10_000)] },
    });
    expect(page.state().incoming.items).toHaveLength(1);
    await act(() => vi.advanceTimersByTimeAsync(4_000));
    expect(toast).not.toHaveBeenCalled();

    // What arrives while the page is open is still announced, once.
    const both = [payment("2", NOW + 5_000), payment("1", NOW - 10_000)];
    vi.mocked(page.sdk.recentIncomingPayments).mockResolvedValue(both);
    await act(() => vi.advanceTimersByTimeAsync(4_000));
    await act(() => vi.advanceTimersByTimeAsync(4_000));
    expect(page.state().incoming.items).toHaveLength(2);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(vi.mocked(toast).mock.calls[0]?.[0]).toContain("$5");
  });

  it("comes as well for what arrived while the number was being kept for longer", async () => {
    vi.useFakeTimers({ now: NOW });
    const ownerSince = iso(NOW - 6 * DAY);
    const record = recordView({
      owner: addressOf("owner"),
      ownerSince,
      claimedAt: iso(NOW + 5_000),
    });
    const page = await show(
      <>
        <Toasts />
        <NumberScreen />
      </>,
      {
        state: linkedState(undefined, { ownerSince, claimedAt: ownerSince }),
        sdk: { claimDemoNumber: async ({ number }) => ({ ok: true, number: number!, record }) },
      },
    );
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    // It came a second before the new link did, and is read a moment after it.
    vi.mocked(page.sdk.recentIncomingPayments).mockResolvedValue([payment("1", NOW + 4_000)]);
    await page.press("keep.action");
    expect(page.state().mine).toMatchObject({ kind: "linked", kept: true });
    await act(() => vi.advanceTimersByTimeAsync(4_000));
    expect(page.state().incoming.items).toHaveLength(1);
    expect(toast).toHaveBeenCalledTimes(1);
  });
});

describe("getting ready while the person reads", () => {
  function WarmUp() {
    useWarmUp();
    return null;
  }

  it("makes the test wallets once, a moment after the page is there", async () => {
    vi.useFakeTimers({ now: NOW });
    const page = await show(<WarmUp />);
    expect(page.sdk.createGuestKeys).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(page.sdk.createGuestKeys).toHaveBeenCalledTimes(1);
    expect(page.state()).toMatchObject({ guest: { phase: "ready" }, mine: { kind: "start" } });
  });

  it("waits while nobody looks at the page", async () => {
    vi.useFakeTimers({ now: NOW });
    const visible = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    const page = await show(<WarmUp />);
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(page.sdk.createGuestKeys).not.toHaveBeenCalled();
    visible.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(page.sdk.createGuestKeys).toHaveBeenCalledTimes(1);
  });

  it("says nothing when it did not work", async () => {
    vi.useFakeTimers({ now: NOW });
    const createGuestKeys = () => Promise.reject(new Error("no money today"));
    const page = await show(<WarmUp />, { sdk: { createGuestKeys } });
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(page.state().mine).toEqual({ kind: "start" });
    expect(page.sdk.createGuestKeys).toHaveBeenCalledTimes(1);
    expect(page.text()).toBe("");
  });
});

describe("what the menu says about this demo", () => {
  /** A number of this kind, linked to the wallet made here for so many days. */
  const withA = (source: NumberSource, days: number, wallet: Wallet = PASSKEY): State => {
    const link = { claimedAt: iso(NOW), expiresAt: iso(NOW + days * DAY) };
    return run(
      createInitialState(),
      { type: "SETUP_STARTED", how: wallet.kind, source },
      { type: "SETUP_DONE", ...claimBy(wallet, link), source, at: NOW },
    );
  };
  const opened = async (state?: State) => {
    const menu = (
      <MemoryRouter>
        <AppMenu onStartOver={() => undefined} canStartOver />
      </MemoryRouter>
    );
    const page = await show(menu, { state, config: practising });
    const trigger = page.find("shell.menu.label")!;
    await act(async () => {
      trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    return page;
  };
  const about = async (state?: State) => {
    const page = await opened(state);
    const item = page
      .all('[role="menuitem"]')
      .find((element) => element.textContent?.trim() === words("shell.menu.about"))!;
    await act(async () => item.click());
    return page;
  };

  it("leaves the app where it is for whoever wants to read more", async () => {
    // Its list and a quick test wallet are in the memory of this page, and would be gone.
    const page = await opened(linkedState());
    const links = page.all('a[role="menuitem"]');
    expect(links.map((link) => [link.getAttribute("href"), link.getAttribute("target")])).toEqual([
      ["/how-it-works", "_blank"],
      ["/privacy", "_blank"],
    ]);
  });

  it("is how long the link of this kind of number lasts", async () => {
    expect((await about()).says("shell.about.body", { days: 7 })).toBe(true);
    expect((await about(withA("telegram", 30))).says("shell.about.body", { days: 30 })).toBe(true);
    // A practice number is there for everybody who wants to try it, so it is free again soon.
    const practice = await about(withA("practice", 1));
    expect(practice.says("shell.about.bodyDay")).toBe(true);
    expect(practice.says("shell.about.body", { days: 1 })).toBe(false);
  });

  it("is what the link says, also after a change of wallets", async () => {
    // One's own number has a day in a test wallet, which is gone with the page.
    const own = await about(withA("telegram", 1, TEST));
    expect(own.says("shell.about.bodyDay")).toBe(true);
    expect(own.says("shell.about.body", { days: 30 })).toBe(false);
    // Linked for a month and then moved to a test wallet: the end of the link is the same.
    const { record } = mineOf(withA("telegram", 30), "linked").claim;
    const moved = run(
      withA("telegram", 30),
      { type: "MOVE_REQUESTED", to: TEST },
      {
        type: "MOVE_DONE",
        wallet: TEST,
        record: { ...record, ownerSince: iso(NOW + DAY) },
        at: NOW,
      },
    );
    expect((await about(moved)).says("shell.about.body", { days: 30 })).toBe(true);
  });
});

describe("starting over while the number is on", () => {
  const dialog = (over: { state?: State } = {}) => {
    const onOpenChange = vi.fn();
    const onUnlink = vi.fn();
    const screen = <StartOverConfirm open onOpenChange={onOpenChange} onUnlink={onUnlink} />;
    return show(screen, { state: linkedState(), ...over }).then((page) => ({
      page,
      onOpenChange,
      onUnlink,
    }));
  };

  it("offers to turn it off first", async () => {
    const { page, onOpenChange, onUnlink } = await dialog();
    expect(page.says("shell.stillLinked.body")).toBe(true);
    await page.press("shell.stillLinked.unlink");
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onUnlink).toHaveBeenCalledTimes(1);
    expect(page.state().mine.kind).toBe("unlinked");
  });

  it("lets the person go on without that", async () => {
    const { page } = await dialog();
    await page.press("shell.stillLinked.anyway");
    expect(page.state().mine).toEqual({ kind: "start" });
    expect(page.sdk.revokeDemoNumber).not.toHaveBeenCalled();
  });

  it("asks nothing when no number is on", async () => {
    const { page } = await dialog({ state: createInitialState() });
    expect(page.text()).toBe("");
  });
});
