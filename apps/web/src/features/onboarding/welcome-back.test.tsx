// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createInitialState } from "@/state/machine";
import { FRIEND, PASSKEY, deferred, linkedTo, run, type World } from "@/state/test-kit";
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
