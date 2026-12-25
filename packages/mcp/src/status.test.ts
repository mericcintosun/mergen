import { afterEach, expect, it, vi } from "vitest";
import { paymentStatus } from "./status";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("does not wait for good when Stellar never answers", async () => {
  vi.useFakeTimers();
  // The time limit of a request goes by the clock of this test as well.
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const limit = new AbortController();
    setTimeout(() => limit.abort(new DOMException("late", "TimeoutError")), ms);
    return limit.signal;
  });
  vi.stubGlobal(
    "fetch",
    (_url: unknown, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason as Error));
      }),
  );
  const ended = vi.fn();
  void paymentStatus("https://rpc.example", "ab".repeat(32)).catch(ended);
  await vi.advanceTimersByTimeAsync(14_000);
  expect(ended).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1_000);
  expect(ended).toHaveBeenCalledOnce();
});
