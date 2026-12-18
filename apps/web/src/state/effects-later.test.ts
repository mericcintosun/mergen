// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EffectContext } from "./effects";
import { effectsLater } from "./effects-later";

const flows = {
  setUp: vi.fn(async () => undefined),
  readRates: vi.fn(async () => undefined),
  stopWatching: vi.fn(),
  startWatcher: vi.fn(() => flows.stopWatching),
};
const createEffects = vi.fn<(ctx: unknown) => typeof flows>(() => {
  if (missing) throw new Error("no connection");
  return flows;
});
let missing = false;

vi.mock("./effects", () => ({ createEffects: (ctx: unknown) => createEffects(ctx) }));

const ctx = { name: "the context" } as unknown as EffectContext;
/** Long enough for the code to be there. */
const loaded = () => vi.waitFor(() => expect(createEffects).toHaveBeenCalled());

beforeEach(() => {
  missing = false;
  vi.clearAllMocks();
});

describe("the flows before their code is there", () => {
  it("makes them once, with what they need", async () => {
    effectsLater(ctx, vi.fn());
    await loaded();
    expect(createEffects).toHaveBeenCalledExactlyOnceWith(ctx);
  });

  it("does what was asked for in the meantime, in order", async () => {
    const order: string[] = [];
    flows.setUp.mockImplementationOnce(async () => void order.push("set up"));
    flows.readRates.mockImplementationOnce(async () => void order.push("rates"));
    const effects = effectsLater(ctx, vi.fn());
    const done = Promise.all([effects.setUp(), effects.readRates()]);
    expect(order).toEqual([]);
    await done;
    expect(order).toEqual(["set up", "rates"]);
  });

  it("does not wait once it is there", async () => {
    const effects = effectsLater(ctx, vi.fn());
    await loaded();
    void effects.setUp();
    expect(flows.setUp).toHaveBeenCalledTimes(1);
  });

  it("watches for money as soon as it can, and stops at any time", async () => {
    const early = effectsLater(ctx, vi.fn()).startWatcher("G1");
    const gone = effectsLater(ctx, vi.fn()).startWatcher("G2");
    gone();
    await vi.waitFor(() => expect(flows.startWatcher).toHaveBeenCalled());
    expect(flows.startWatcher.mock.calls).toEqual([["G1"]]);
    early();
    expect(flows.stopWatching).toHaveBeenCalledTimes(1);
  });

  it("says so when it cannot be loaded, and leaves nobody waiting", async () => {
    missing = true;
    const onMissing = vi.fn();
    const effects = effectsLater(ctx, onMissing);
    await expect(effects.setUp()).resolves.toBeUndefined();
    expect(onMissing).toHaveBeenCalledTimes(1);
  });
});
