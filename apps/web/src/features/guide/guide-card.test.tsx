// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { GUIDE_STEPS, createInitialState, type GuideStep, type State } from "@/state/machine";
import { linkedState, run, unlinkedState } from "@/state/test-kit";
import { leave, show } from "../test-screen";
import { GuideCard } from "./guide-card";

afterEach(leave);

const after = (from: State, ...steps: GuideStep[]): State => {
  const done = { ...from.guide.done };
  for (const step of steps) done[step] = true;
  return { ...from, guide: { ...from.guide, done } };
};
const actions = GUIDE_STEPS.slice(1).map((step) => `guide.actions.${step}`);

describe("the guide", () => {
  it("has one button, for the next thing worth trying", async () => {
    const onMove = vi.fn();
    const onTurnOff = vi.fn();
    const card = <GuideCard onMove={onMove} onTurnOff={onTurnOff} />;
    const offered = (page: Awaited<ReturnType<typeof show>>) =>
      actions.filter((action) => page.find(action));

    const receive = await show(card, { state: linkedState() });
    expect(offered(receive)).toEqual(["guide.actions.receive"]);
    await receive.press("guide.actions.receive");
    expect(receive.state()).toMatchObject({ tab: "pay", pay: { prefill: "own" } });

    const move = await show(card, { state: after(linkedState(), "receive") });
    expect(offered(move)).toEqual(["guide.actions.move"]);
    await move.press("guide.actions.move");
    expect(onMove).toHaveBeenCalledTimes(1);

    const unlink = await show(card, { state: after(linkedState(), "receive", "move") });
    await unlink.press("guide.actions.unlink");
    expect(onTurnOff).toHaveBeenCalledTimes(1);

    // "Your number is off" has the button for the last one itself.
    const blocked = await show(card, { state: after(unlinkedState(), "receive", "move") });
    expect(offered(blocked)).toEqual([]);
  });

  it("marks the step it is on, and counts the ones that were done", async () => {
    const page = await show(<GuideCard />, { state: after(linkedState(), "move") });
    expect(page.says("guide.progress", { done: 2, total: 5 })).toBe(true);
    const current = page.all('li[aria-current="step"]');
    expect(current).toHaveLength(1);
    expect(page.all("li").indexOf(current[0]!)).toBe(GUIDE_STEPS.indexOf("receive"));
  });

  it("ticks nothing for a press", async () => {
    const page = await show(<GuideCard />, { state: linkedState() });
    await page.press("guide.actions.receive");
    expect(page.state().guide.done.receive).toBe(false);
  });

  it("waits while something about the number is being changed", async () => {
    const state = run(after(linkedState(), "receive"), { type: "MOVE_REQUESTED", to: null });
    const page = await show(<GuideCard onMove={() => undefined} />, { state });
    expect(page.find("guide.actions.move")?.disabled ?? true).toBe(true);
  });

  it("can be hidden, and done once more at the end", async () => {
    const page = await show(<GuideCard />, { state: after(linkedState(), ...GUIDE_STEPS) });
    expect(page.says("guide.done")).toBe(true);
    await page.press("guide.again");
    expect(page.says("guide.progress", { done: 1, total: 5 })).toBe(true);
    await page.press("guide.hide");
    expect(page.text()).toBe("");
    expect((await show(<GuideCard />, { state: createInitialState() })).text()).not.toBe("");
  });
});
