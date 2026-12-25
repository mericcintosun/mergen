import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { soonest } from "./soonest";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const NEVER = 60_000;
const after = <T>(ms: number, answer: () => T) =>
  new Promise<T>((resolve, reject) => {
    setTimeout(() => {
      try {
        resolve(answer());
      } catch (err) {
        reject(err);
      }
    }, ms);
  });
const offline = () => {
  throw new TypeError("fetch failed");
};

/** Asks machines that take turns, and says how it ended and when. */
async function outcomeOf(...machines: Array<() => Promise<string>>) {
  const began = Date.now();
  const ask = vi.fn(() => machines[ask.mock.calls.length - 1]!());
  const outcome = soonest(ask).then(
    (answer) => ({ answer, at: Date.now() - began }),
    (error: Error) => ({ error: error.message, at: Date.now() - began }),
  );
  await vi.runAllTimersAsync();
  return { asked: ask.mock.calls.length, ...(await outcome) };
}

it("asks once when the answer comes in time", async () => {
  const seen = await outcomeOf(() => after(900, () => "first"));
  expect(seen).toEqual({ asked: 1, answer: "first", at: 900 });
});

it("asks again when the first machine is slow, and takes the first answer", async () => {
  const slow = () => after(NEVER, () => "slow");
  const quick = () => after(400, () => "quick");
  expect(await outcomeOf(slow, quick)).toEqual({ asked: 2, answer: "quick", at: 3400 });
  expect(await outcomeOf(slow, () => after(1, offline), quick)).toEqual({
    asked: 3,
    answer: "quick",
    at: 6400,
  });
});

it("fails at once on a device that is offline, and at the latest after fifteen seconds", async () => {
  expect(await outcomeOf(() => after(5, offline))).toEqual({
    asked: 1,
    error: "fetch failed",
    at: 5,
  });
  const silent = () => after(NEVER, () => "too late");
  expect(await outcomeOf(silent, silent, silent)).toEqual({
    asked: 3,
    error: "Stellar did not answer.",
    at: 15_000,
  });
});
