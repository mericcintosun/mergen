// @vitest-environment happy-dom
/** The frame of the app with its tabs, as a person goes from one to the other. */
import { act } from "react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ActivityScreen from "@/features/activity/activity-screen";
import NumberScreen from "@/features/number/number-screen";
import { askTelegram } from "@/features/onboarding/telegram";
import PayScreen from "@/features/pay/pay-screen";
import { leave, show, words } from "@/features/test-screen";
import { createInitialState, type State } from "@/state/machine";
import {
  DAY,
  NOW,
  PASSKEY,
  REAL,
  addressOf,
  deferred,
  found,
  foundInfo,
  iso,
  linkedState,
  lookedUp,
  ownLinkedState,
  recordView,
  run,
  type World,
} from "@/state/test-kit";
import { AppFrame } from "./app-layout";

const start = createInitialState();

vi.mock("@mergenpay/passkey/support", () => ({
  passkeySupport: async () => "yes",
  unlockMethod: () => "touch-id",
}));
vi.mock("@/features/onboarding/telegram", async (original) => ({
  ...(await original<typeof import("@/features/onboarding/telegram")>()),
  askTelegram: vi.fn(async () => ({ ok: true, idToken: "token" })),
}));

beforeEach(() => vi.useFakeTimers({ now: NOW }));
afterEach(async () => {
  await leave();
  vi.useRealTimers();
});

const open = (state: State, world: World = {}) =>
  show(
    <MemoryRouter initialEntries={["/app"]}>
      <Routes>
        <Route path="/app" element={<AppFrame />}>
          <Route index element={<NumberScreen />} />
          <Route path="pay" element={<PayScreen />} />
          <Route path="activity" element={<ActivityScreen />} />
        </Route>
      </Routes>
    </MemoryRouter>,
    { ...world, state },
  );
type Page = Awaited<ReturnType<typeof open>>;

/** Opens the menu with the keyboard, and chooses a line in it. */
async function choose(page: Page, key: string) {
  const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true });
  await act(async () => page.find("shell.menu.label")!.dispatchEvent(enter));
  const item = page.all('[role="menuitem"]').find((line) => line.textContent.includes(words(key)))!;
  await act(async () => item.click());
}

describe("the tabs", () => {
  const TABS = ["shell.tabs.mine", "shell.tabs.pay", "shell.tabs.activity"];
  const tabs = (page: Page) => TABS.filter((tab) => page.find(tab));

  it("are not there on a first visit: there is one thing to do", async () => {
    expect(tabs(await open(start))).toEqual([]);
    expect(tabs(await open(linkedState()))).toEqual(TABS);
  });

  it("are there for somebody who came back to a wallet, also while it has no number", async () => {
    const back = { ...start, wallets: { ...start.wallets, passkey: PASSKEY } };
    const page = await open(back);
    expect(tabs(page)).toEqual(TABS);
    // What is in it is there as well.
    expect(page.says("number.inWallet.passkey")).toBe(true);
    // A new number does not take them away while it is being made.
    const setting = await open(run(back, { type: "SETUP_STARTED", how: "passkey" }));
    expect(tabs(setting)).toEqual(TABS);
    expect(tabs(await open(run(start, { type: "SETUP_STARTED", how: "test" })))).toEqual([]);
  });
});

describe("starting over", () => {
  const linked = linkedState(PASSKEY);

  it("asks first while the number is on", async () => {
    const page = await open(linked);
    await choose(page, "shell.menu.startOver");
    expect(page.says("shell.stillLinked.title")).toBe(true);
    expect(page.state().mine.kind).toBe("linked");
  });

  it("asks nothing when the number does not lead here any more", async () => {
    const ended = linkedState(PASSKEY, { expiresAt: iso(NOW) });
    const taken = run(
      linked,
      { type: "KEEP_REQUESTED" },
      { type: "KEEP_FAILED", reason: "taken", at: NOW },
    );
    for (const state of [ended, taken]) {
      const page = await open(state);
      await choose(page, "shell.menu.startOver");
      expect(page.says("shell.stillLinked.title")).toBe(false);
      expect(page.state().mine).toEqual({ kind: "start" });
    }
  });
});

describe("the command menu", () => {
  it("offers to pay the person's own number only while it can be paid", async () => {
    const offered = async (state: State) => {
      const page = await open(state);
      const shortcut = new KeyboardEvent("keydown", { key: "k", metaKey: true, bubbles: true });
      await act(async () => document.dispatchEvent(shortcut));
      expect(page.says("command.actions.paySample")).toBe(true);
      return page.says("command.actions.payMine");
    };
    expect(await offered(linkedState(PASSKEY))).toBe(true);
    expect(await offered(linkedState(PASSKEY, { expiresAt: iso(NOW) }))).toBe(false);
  });
});

describe("paying somebody while a number of one's own is kept for longer", () => {
  it("disturbs nothing: not the check, not its clock, and not the note on this device", async () => {
    const proof = deferred<Uint8Array>();
    const friend = { owner: addressOf("stranger") };
    // Their number is typed in already, and so is the amount.
    const state = run(
      lookedUp(ownLinkedState(PASSKEY), foundInfo(friend)),
      { type: "AMOUNT_CHANGED", amount: 5 },
      { type: "TAB_CHANGED", tab: "mine" },
    );
    const record = recordView({ owner: PASSKEY.address, expiresAt: iso(NOW + 30 * DAY) });
    const page = await open(state, {
      prover: { prove: () => proof.promise },
      sdk: {
        resolvePhone: async () => found(friend),
        claimProvenNumber: async ({ makeProof }) => {
          await makeProof({} as Parameters<typeof makeProof>[0]);
          return { ok: true, number: "", record };
        },
      },
    });
    const soFar = () => document.querySelector('[role="timer"]')?.textContent;
    await page.press("keep.action");
    expect(askTelegram).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTimeAsync(20_000));
    expect(soFar()).toBe(words("time.remainingSeconds", { minutes: 0, seconds: "20" }));

    await page.press("shell.tabs.pay");
    await act(async () => vi.advanceTimersByTimeAsync(5_000));
    await page.press("pay.review");
    await page.press("tray.confirm.passkey", { method: "Touch ID" });
    expect(page.state().pay.tray.kind).toBe("receipt");
    await page.press("tray.receipt.done");
    await page.press("shell.tabs.mine");
    expect(soFar()).toBe(words("time.remainingSeconds", { minutes: 0, seconds: "25" }));

    await act(async () => proof.resolve(new Uint8Array(4)));
    expect(page.says("keep.done", { date: "January 16" })).toBe(true);
    // The payment wrote it, to remember who was paid. The next visit finds the number in it.
    expect(page.passkeys.remember).toHaveBeenCalledExactlyOnceWith({
      number: expect.objectContaining({ e164: REAL }),
      people: expect.anything(),
    });
  });
});
