// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_AMOUNT,
  GUIDE_STEPS,
  createInitialState,
  type AfterMove,
  type GuideStep,
  type State,
  type Trial,
} from "@/state/machine";
import { formatMoney } from "@/state/money";
import { useMergen } from "@/state/store";
import {
  hashOf,
  linkedState,
  refusal,
  run,
  transactionOf,
  unlinkedState,
  type World,
} from "@/state/test-kit";
import type { Sdk } from "@/state/effects";
import { leave, show } from "../test-screen";
import { GuideCard } from "./guide-card";

afterEach(async () => {
  await leave();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const after = (from: State, ...steps: GuideStep[]): State => {
  const done = { ...from.guide.done };
  for (const step of steps) done[step] = true;
  return { ...from, guide: { ...from.guide, done } };
};
const actions = GUIDE_STEPS.slice(1).map((step) => `guide.actions.${step}`);
/** How many things there are to try. */
const total = GUIDE_STEPS.length;
/** The app after a change of wallets, with what became of the two payments so far. */
const moved = (afterMove: AfterMove, ...steps: GuideStep[]): State => {
  const state = after(linkedState(), "receive", "move", ...steps);
  return { ...state, guide: { ...state.guide, afterMove } };
};
const trial = (status: Trial["status"], href: string | null = null): Trial => ({ status, href });
/** The amount that the first button names. */
const money = { money: formatMoney(DEFAULT_AMOUNT, "USDC") };
/** The buttons of the guide that are on the page. */
const offered = (page: Awaited<ReturnType<typeof show>>) =>
  actions.filter((action) => page.find(action, money));

describe("the guide", () => {
  it("has one button, for the next thing worth trying", async () => {
    const onMove = vi.fn();
    const onTurnOff = vi.fn();
    const card = <GuideCard onMove={onMove} onTurnOff={onTurnOff} />;

    const receive = await show(card, { state: linkedState() });
    expect(offered(receive)).toEqual(["guide.actions.receive"]);
    await receive.press("guide.actions.receive", money);
    expect(receive.state()).toMatchObject({ tab: "pay", pay: { prefill: "own" } });

    const move = await show(card, { state: after(linkedState(), "receive") });
    expect(offered(move)).toEqual(["guide.actions.move"]);
    await move.press("guide.actions.move");
    expect(onMove).toHaveBeenCalledTimes(1);

    const both = { old: trial("waiting"), fresh: trial("waiting") };
    const again = await show(card, { state: moved(both) });
    expect(offered(again)).toEqual(["guide.actions.again"]);
    await again.press("guide.actions.again");
    expect(again.state().guide.afterMove?.old?.status).not.toBe("waiting");

    const unlink = await show(card, { state: after(linkedState(), "receive", "move", "again") });
    expect(offered(unlink)).toEqual(["guide.actions.unlink"]);
    await unlink.press("guide.actions.unlink");
    expect(onTurnOff).toHaveBeenCalledTimes(1);

    // "Your number is off" has the button for the last one itself.
    const blocked = await show(card, { state: after(unlinkedState(), "receive", "move", "again") });
    expect(offered(blocked)).toEqual([]);
  });

  describe("after a change of wallets", () => {
    /** What the card says of the two payments: on a phone and on a large screen alike. */
    const rows = (page: Awaited<ReturnType<typeof show>>) =>
      page
        .all("[data-payment]")
        .map((row) => `${row.getAttribute("data-payment")} ${row.getAttribute("data-status")}`);

    it("shows the payment for the old wallet beside the one for the number", async () => {
      const page = await show(<GuideCard />, {
        state: moved({ old: trial("waiting"), fresh: trial("waiting") }),
      });
      expect(new Set(rows(page))).toEqual(new Set(["old waiting", "fresh waiting"]));
      expect(page.says("guide.afterMove.waiting.old")).toBe(true);
      expect(page.says("guide.afterMove.waiting.fresh")).toBe(true);
      expect(page.all("[data-payment] a")).toEqual([]);
    });

    it("waits while they are on their way", async () => {
      const page = await show(<GuideCard />, {
        state: moved({ old: trial("sending"), fresh: trial("waiting") }),
      });
      expect(page.find("guide.actions.again")?.disabled).toBe(true);
      expect(page.says("guide.afterMove.sending")).toBe(true);
    });

    it("keeps what came of them in view, with a way to look, until the person goes on", async () => {
      const ends = {
        old: trial("stopped", "https://stellar.test/old"),
        fresh: trial("arrived", "https://stellar.test/new"),
      };
      const page = await show(<GuideCard onTurnOff={() => undefined} />, {
        state: moved(ends, "again"),
      });
      expect(page.says("guide.afterMove.stopped")).toBe(true);
      expect(page.says("guide.afterMove.arrived")).toBe(true);
      const links = page.all("[data-payment] a").map((link) => link.getAttribute("href"));
      expect(new Set(links)).toEqual(new Set([ends.old.href, ends.fresh.href]));
      expect(offered(page)).toEqual(["guide.actions.unlink"]);
    });

    describe("on a small screen, where the card is under the number", () => {
      const both = { old: trial("waiting"), fresh: trial("waiting") };
      /** The card, with the change of wallets and "Keep it longer" behind its buttons. */
      function Card() {
        const { actions } = useMergen();
        return (
          <>
            <GuideCard onMove={() => actions.moveTo("test")} />
            <button data-keep onClick={() => actions.keepNumber()} />
          </>
        );
      }
      /** The page, and how often it was moved to the card. */
      const watched = async (state: State, world: World = {}) => {
        vi.useFakeTimers();
        // As Chrome does it. Its answer once took the whole page down.
        const shown = vi
          .spyOn(Element.prototype, "scrollIntoView")
          .mockImplementation(() => Promise.resolve() as unknown as void);
        const page = await show(<Card />, { ...world, state });
        const after = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));
        return { page, after, times: () => shown.mock.calls.length };
      };
      const beforeMove = () => after(linkedState(), "receive");
      /** Stellar after the change: what was approved for the old wallet is refused. */
      const network = (): Partial<Sdk> => {
        let old: string | null = null;
        return {
          prepareCheckedPayment: async ({ from, to }) => {
            if (to === old) throw refusal("recipient_changed");
            old ??= to;
            return transactionOf(from);
          },
          submitSigned: vi
            .fn(async () => ({ hash: hashOf("a") }))
            .mockRejectedValueOnce(refusal("failed", hashOf("f"))),
        };
      };

      it("shows both once the number has shown its new wallet, before anything is sent", async () => {
        const { page, after, times } = await watched(beforeMove());
        await page.press("guide.actions.move");
        await after(500);
        expect(page.state().guide.afterMove?.fresh.status).toBe("waiting");
        expect(times()).toBe(0);
        await after(2_000);
        expect(times()).toBe(1);
        // Once: the person can look at the rest of the page after that.
        await after(60_000);
        expect(times()).toBe(1);
      });

      it("leaves the page to somebody who is looking around", async () => {
        const { page, after, times } = await watched(beforeMove(), { sdk: network() });
        await page.press("guide.actions.move");
        vi.stubGlobal("scrollY", 300);
        await after(5_000);
        expect(times()).toBe(0);

        // Their press is about the two payments, so now they come into view. The answers of
        // Stellar, one after the other, do not move the page again.
        await page.press("guide.actions.again");
        expect(times()).toBe(1);
        await after(60_000);
        expect(page.state().guide.afterMove).toMatchObject({
          old: { status: "stopped" },
          fresh: { status: "arrived" },
        });
        expect(times()).toBe(1);
      });

      it("comes back to them with the next press only, when one could not be sent", async () => {
        const submitSigned = () => Promise.reject(new Error("no connection"));
        const sdk = { ...network(), submitSigned };
        const { page, after, times } = await watched(beforeMove(), { sdk });
        await page.press("guide.actions.move");
        vi.stubGlobal("scrollY", 300);
        await after(5_000);
        for (const press of [1, 2]) {
          await page.press("guide.actions.again");
          await after(60_000);
          expect(page.state().guide.afterMove?.old?.status).toBe("failed");
          expect(times()).toBe(press);
        }
      });

      it("stays where it is when no wallet has changed", async () => {
        // Whoever comes back to the screen, with the two payments not sent yet.
        const back = await watched(moved(both));
        await back.after(5_000);
        expect(back.times()).toBe(0);

        // Keeping the number for longer: the answer stands further down.
        await act(async () => back.page.all("[data-keep]")[0]!.click());
        await back.after(5_000);
        expect(back.page.state().mine).toMatchObject({ kind: "linked", problem: null });
        expect(back.page.sdk.claimDemoNumber).toHaveBeenCalledTimes(1);
        expect(back.times()).toBe(0);

        for (const state of [linkedState(), beforeMove()]) {
          const { after: later, times } = await watched(state);
          await later(5_000);
          expect(times()).toBe(0);
        }
      });
    });

    it("is about the new payment alone when none was approved before", async () => {
      const page = await show(<GuideCard />, {
        state: moved({ old: null, fresh: trial("waiting") }),
      });
      expect(new Set(rows(page))).toEqual(new Set(["fresh waiting"]));
      expect(page.says("guide.afterMove.onlyNew", money)).toBe(true);
      expect(page.find("guide.afterMove.sendNew", money)).toBeTruthy();
      expect(offered(page)).toEqual([]);
    });
  });

  it("marks the step it is on, and counts the ones that were done", async () => {
    const page = await show(<GuideCard />, { state: after(linkedState(), "move") });
    expect(page.says("guide.progress", { done: 2, total })).toBe(true);
    const current = page.all('li[aria-current="step"]');
    expect(current).toHaveLength(1);
    expect(page.all("li").indexOf(current[0]!)).toBe(GUIDE_STEPS.indexOf("receive"));
  });

  it("is on the last step while the number is off, whatever was skipped", async () => {
    // Turned off without a change of wallet: that step cannot be done any more.
    const page = await show(<GuideCard />, { state: after(unlinkedState(), "receive") });
    expect(page.says("guide.progress", { done: 3, total })).toBe(true);
    const steps = page.all("li");
    const current = page.all('li[aria-current="step"]');
    expect(current.map((step) => steps.indexOf(step))).toEqual([GUIDE_STEPS.indexOf("blocked")]);
    // The skipped one is neither ticked nor the one to do: it still shows its number.
    const skipped = steps[GUIDE_STEPS.indexOf("move")]!;
    expect(skipped.querySelector("span")!.textContent).toBe(
      String(GUIDE_STEPS.indexOf("move") + 1),
    );
    expect(page.state().guide.done.move).toBe(false);
    expect(offered(page)).toEqual([]);

    // With the last one done as well nothing is left to do with this number, and nothing is
    // called done that was not.
    const paid = await show(<GuideCard />, { state: after(unlinkedState(), "receive", "blocked") });
    expect(paid.all('li[aria-current="step"]')).toEqual([]);
    expect(paid.says("guide.done")).toBe(false);

    // A new number brings the skipped step back.
    const again = run(after(unlinkedState(), "receive", "blocked"), {
      type: "SETUP_STARTED",
      how: "test",
    });
    const back = await show(<GuideCard />, { state: again });
    const waiting = back.all('li[aria-current="step"]');
    expect(waiting.map((step) => back.all("li").indexOf(step))).toEqual([
      GUIDE_STEPS.indexOf("move"),
    ]);
  });

  it("ticks nothing for a press", async () => {
    const page = await show(<GuideCard />, { state: linkedState() });
    await page.press("guide.actions.receive", money);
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
    expect(page.says("guide.progress", { done: 1, total })).toBe(true);
    await page.press("guide.hide");
    expect(page.text()).toBe("");

    // It ends with the number turned off, and starts again with a new one.
    const over = await show(<GuideCard />, { state: after(unlinkedState(), ...GUIDE_STEPS) });
    await over.press("guide.again");
    expect(over.state().mine.kind).toBe("start");
    expect(over.says("guide.progress", { done: 0, total })).toBe(true);
    expect((await show(<GuideCard />, { state: createInitialState() })).text()).not.toBe("");
  });
});
