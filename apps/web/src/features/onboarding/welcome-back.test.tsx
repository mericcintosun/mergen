// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { phoneForSpeech } from "@/lib/format";
import { createInitialState } from "@/state/machine";
import {
  FRIEND,
  PASSKEY,
  REAL,
  deferred,
  endedFor,
  linkedTo,
  run,
  type World,
} from "@/state/test-kit";
import { leave, plain, show, words } from "../test-screen";
import NumberScreen from "../number/number-screen";

afterEach(leave);

type Opened = Awaited<ReturnType<NonNullable<NonNullable<World["passkeys"]>["open"]>>>;
const IDENTIFIER = "e".repeat(64);
const remembered: Opened = {
  ok: true,
  value: {
    address: PASSKEY.address,
    note: { number: { e164: FRIEND, identifier: IDENTIFIER, source: "demo" }, people: {} },
  },
};
const locked = run(createInitialState(), { type: "SAVED_WALLET_FOUND" });

describe("coming back", () => {
  it("opens with one press, and shows the number only after that", async () => {
    const opened = deferred<Opened>();
    const page = await show(<NumberScreen />, {
      state: locked,
      passkeys: { open: () => opened.promise },
      sdk: { readDirectory: async () => linkedTo(PASSKEY.address) },
    });
    expect(page.says("open.title")).toBe(true);
    expect(page.text()).not.toContain("7 7 7");

    await page.press("open.action");
    expect(page.find("open.opening")?.disabled).toBe(true);
    expect(page.find("open.without")?.disabled).toBe(true);

    await act(async () => opened.resolve(remembered));
    expect(page.state().mine).toMatchObject({ kind: "linked", claim: { number: FRIEND } });
    expect(page.says("number.ready")).toBe(true);
  });

  it("takes the keyboard along when the button that was pressed goes with its screen", async () => {
    const world: World = {
      state: locked,
      passkeys: { open: async () => remembered },
      sdk: { readDirectory: async () => linkedTo(PASSKEY.address) },
    };
    const place = () => plain(document.activeElement?.textContent);
    const page = await show(<NumberScreen />, world);
    page.find("open.action")!.focus();
    await page.press("open.action");
    expect(page.says("number.ready")).toBe(true);
    expect(place()).toBe(words("number.title"));

    // Whoever is somewhere else by then stays there.
    const again = await show(
      <>
        <NumberScreen />
        <button>Elsewhere</button>
      </>,
      world,
    );
    const elsewhere = again.all("button").at(-1)!;
    elsewhere.focus();
    await again.press("open.action");
    expect(place()).toBe("Elsewhere");
  });

  it("shows the number after the end of its link as well, with a way to link it again", async () => {
    for (const { e164, source, ended } of [
      { e164: FRIEND, source: "demo", ended: "keep.ended" },
      { e164: REAL, source: "telegram", ended: "keep.endedOwn" },
    ] as const) {
      const number = { e164, identifier: IDENTIFIER, source };
      const page = await show(<NumberScreen />, {
        state: locked,
        passkeys: {
          open: async () => ({
            ok: true,
            value: { address: PASSKEY.address, note: { number, people: {} } },
          }),
        },
        sdk: { readDirectory: async () => endedFor(PASSKEY.address) },
      });
      await page.press("open.action");
      expect(page.text(), source).toContain(phoneForSpeech(e164));
      expect(page.says("keep.nobody"), source).toBe(true);
      expect(page.says(ended), source).toBe(true);
      expect(page.find("keep.again")?.disabled, source).toBe(false);
      // Not the first screen, where one press would give them another number.
      expect(page.find("setup.start"), source).toBeNull();
    }
  });

  it("says that the earlier number is gone when it was turned off meanwhile", async () => {
    const page = await show(<NumberScreen />, {
      state: locked,
      passkeys: { open: async () => remembered },
      sdk: { readDirectory: async () => ({ status: "none" }) },
    });
    await page.press("open.action");
    expect(page.says("setup.leadLost")).toBe(true);
    // The three steps are explained as usual once they begin.
    await page.press("setup.start");
    expect(page.says("setup.leadLost")).toBe(false);
  });

  it("shows what is in the wallet, but not while another wallet gets the number", async () => {
    const back = run(
      createInitialState(),
      { type: "SETUP_WALLET", wallet: PASSKEY },
      { type: "BALANCE_READ", balance: { USDC: 20, XLM: 100 } },
    );
    const card = (page: Awaited<ReturnType<typeof show>>) => page.all("#balance-title").length;
    expect(card(await show(<NumberScreen />, { state: back }))).toBe(1);
    for (const [how, cards] of [
      ["passkey", 1],
      ["test", 0],
    ] as const) {
      const state = run(back, { type: "SETUP_STARTED", how });
      expect(card(await show(<NumberScreen />, { state })), how).toBe(cards);
    }
  });

  it("says why it did not open, and can be tried again", async () => {
    const page = await show(<NumberScreen />, { state: locked });
    vi.mocked(page.passkeys.open).mockResolvedValueOnce({ ok: false, reason: "cancelled" });
    await page.press("open.action");
    expect(page.says("open.errors.cancelled")).toBe(true);
    await page.press("open.action");
    expect(page.says("open.errors.cancelled")).toBe(false);
    expect(page.find("setup.start")).not.toBeNull();
  });

  it("lets somebody pick their wallet where nothing is known of it", async () => {
    const opened = deferred<Opened>();
    const page = await show(<NumberScreen />, { passkeys: { open: () => opened.promise } });
    await page.press("setup.before");
    expect(page.says("open.pick")).toBe(true);
    expect(page.find("setup.back")?.disabled).toBe(true);

    const { address } = PASSKEY;
    await act(async () => opened.resolve({ ok: true, value: { address, note: null } }));
    expect(page.says("recall.title")).toBe(true);
  });

  it("says when there is none to pick, and goes back to the first screen", async () => {
    const page = await show(<NumberScreen />, {
      passkeys: { open: async () => ({ ok: false, reason: "not_found" }) },
    });
    await page.press("setup.before");
    expect(page.says("open.errors.none")).toBe(true);
    expect(page.find("open.without")).toBeNull();
    await page.press("setup.back");
    expect(page.find("setup.start")).not.toBeNull();
  });

  it("can be left for a new start", async () => {
    const page = await show(<NumberScreen />, { state: locked });
    await page.press("open.without");
    expect(page.find("setup.start")).not.toBeNull();
    expect(page.passkeys.open).not.toHaveBeenCalled();
  });
});
