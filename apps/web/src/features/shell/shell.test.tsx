// @vitest-environment happy-dom
import { act } from "react";
import { toast } from "sonner";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createInitialState, type State } from "@/state/machine";
import { DAY, NOW, addressOf, hashOf, iso, linkedState } from "@/state/test-kit";
import { leave, show } from "../test-screen";
import { StartOverConfirm } from "./start-over-confirm";
import { useArrivalToast } from "./use-arrival-toast";
import { useWarmUp } from "./use-warm-up";

vi.mock("sonner", () => ({ toast: vi.fn() }));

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
