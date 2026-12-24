// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { formatPhone } from "@/lib/format";
import { createInitialState } from "@/state/machine";
import {
  DAY,
  FRIEND,
  NOW,
  OWN,
  PASSKEY,
  addressOf,
  config,
  deferred,
  found,
  iso,
  run,
} from "@/state/test-kit";
import { leave, plain, show } from "../test-screen";
import NumberScreen from "../number/number-screen";

afterEach(leave);

/** The wallet is open, on a device that knows nothing about its number. */
const state = run(
  createInitialState(),
  { type: "OPEN_REQUESTED", pick: true },
  { type: "OPENED", address: PASSKEY.address, remembered: false },
);
const field = () => document.querySelector("input")!;

describe("saying which number is yours", () => {
  it("shows the number once Stellar says that it leads to this wallet", async () => {
    const answer = deferred<ReturnType<typeof found>>();
    const page = await show(<NumberScreen />, {
      state,
      sdk: { resolvePhone: () => answer.promise },
    });
    expect(page.says("recall.title")).toBe(true);
    await page.type(formatPhone(FRIEND));
    await page.press("recall.action");
    expect(page.sdk.resolvePhone).toHaveBeenCalledWith(FRIEND, expect.anything());
    for (const key of ["recall.checking", "recall.skip"])
      expect(page.find(key)?.disabled, key).toBe(true);
    expect(field().readOnly).toBe(true);

    await act(async () => answer.resolve(found({ owner: PASSKEY.address }, FRIEND)));
    expect(page.state().mine).toMatchObject({ kind: "linked", claim: { number: FRIEND } });
    expect(page.says("number.ready")).toBe(true);
  });

  it("shows it after the end of its link too, with a way to link it again", async () => {
    const expiredAt = iso(NOW - DAY);
    const { record: was } = found({ owner: PASSKEY.address, expiresAt: expiredAt }, FRIEND);
    const page = await show(<NumberScreen />, {
      state,
      sdk: {
        resolvePhone: async () => ({ status: "expired", path: "blind", expiredAt, was }),
      },
    });
    await page.type(FRIEND);
    await page.press("recall.action");
    expect(page.says("recall.errors.elsewhere")).toBe(false);
    expect(page.state().mine).toMatchObject({ kind: "linked", claim: { number: FRIEND } });
    expect(page.find("keep.again")?.disabled).toBe(false);
  });

  it("says what is wrong with it, until something else is typed", async () => {
    const page = await show(<NumberScreen />, {
      state,
      sdk: { resolvePhone: async () => found({ owner: addressOf("stranger") }) },
    });
    await page.type("hello");
    await page.press("recall.action");
    expect(page.says("recall.errors.invalid")).toBe(true);
    expect(field().getAttribute("aria-invalid")).toBe("true");
    expect(page.sdk.resolvePhone).not.toHaveBeenCalled();

    await page.type(FRIEND);
    expect(page.says("recall.errors.invalid")).toBe(false);
    await page.press("recall.action");
    expect(page.says("recall.errors.elsewhere")).toBe(true);
    expect(page.state().mine.kind).toBe("recall");
    // Another number is being typed, so this is no longer about what is there.
    await page.type(FRIEND.slice(0, -1));
    expect(page.says("recall.errors.elsewhere")).toBe(false);
  });

  it("gives the same wallet a new number when the old one is forgotten", async () => {
    const page = await show(<NumberScreen />, { state });
    await page.press("recall.skip");
    expect(page.state().mine).toMatchObject({
      kind: "linked",
      claim: { number: OWN, wallet: PASSKEY },
    });
    expect(page.passkeys.make).not.toHaveBeenCalled();
  });

  it("lets a pasted number take the place of the beginning that is written there", async () => {
    const page = await show(<NumberScreen />, { state });
    const paste = async (text: string) => {
      const event = new Event("paste", { bubbles: true, cancelable: true });
      Object.assign(event, { clipboardData: { getData: () => text } });
      await act(async () => field().dispatchEvent(event));
      return event.defaultPrevented;
    };
    expect(await paste(`Pay me: ${FRIEND}`)).toBe(true);
    expect(field().value).toBe(formatPhone(FRIEND));
    await page.press("recall.action");
    expect(page.sdk.resolvePhone).toHaveBeenCalledWith(FRIEND, expect.anything());
    // Anything else goes where the caret is, as everywhere.
    expect(await paste("777")).toBe(false);
  });

  it("writes the beginning for them only while every number begins the same", async () => {
    const directory = { ...config.directory, telegram: null };
    await show(<NumberScreen />, { state, config: { directory } });
    expect(plain(field().value)).toBe("+44 7700 900");
    await show(<NumberScreen />, { state });
    expect(field().value).toBe("");
  });
});
