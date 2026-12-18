import { afterEach, expect, it, vi } from "vitest";
import { createTurn } from "./turn";

afterEach(() => vi.useRealTimers());

/** Something that ends when the test says so. */
function held() {
  let end: () => void = () => undefined;
  const work = new Promise<void>((resolve) => (end = resolve));
  return { work: () => work, end: () => end() };
}

it("does not make anybody wait when nothing is under way", async () => {
  const turn = createTurn();
  await turn.wait();
});

it("lets the next one through when the last one has ended, also when it failed", async () => {
  const turn = createTurn();
  const first = held();
  const order: string[] = [];
  turn.take(async () => {
    await first.work();
    order.push("first");
    throw new Error("nobody sells test dollars");
  });
  const next = turn.wait().then(() => order.push("next"));
  first.end();
  await next;
  expect(order).toEqual(["first", "next"]);
  await turn.wait();
});

it("starts one after the other", async () => {
  const turn = createTurn();
  const order: number[] = [];
  for (const n of [1, 2, 3]) {
    turn.take(async () => {
      await Promise.resolve();
      order.push(n);
    });
  }
  await turn.wait();
  expect(order).toEqual([1, 2, 3]);
});

it("stops waiting for something that never ends", async () => {
  vi.useFakeTimers();
  const turn = createTurn();
  turn.take(() => new Promise(() => undefined));
  const done = vi.fn();
  void turn.wait().then(done);
  await vi.advanceTimersByTimeAsync(19_000);
  expect(done).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(2_000);
  expect(done).toHaveBeenCalled();
});
