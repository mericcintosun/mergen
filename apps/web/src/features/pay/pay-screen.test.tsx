// @vitest-environment happy-dom
import { act } from "react";
import { picturesInWords } from "@mergenpay/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LOOKUP_DEBOUNCE_MS } from "@/state/store";
import { createInitialState, type LookupResult, type State } from "@/state/machine";
import {
  FRIEND,
  NOW,
  OPTION,
  OWN,
  OWN_TYPED,
  PASSKEY,
  PRACTICE,
  TELEGRAM,
  THEIRS,
  entryE164,
  found,
  foundInfo,
  iso,
  linkedState,
  lookedUp,
  practising,
  recordInfo,
  run,
  unlinkedState,
} from "@/state/test-kit";
import { leave, onPhone, show, words } from "../test-screen";
import PayScreen from "./pay-screen";

afterEach(async () => {
  await leave();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const pay = run(createInitialState(), { type: "TAB_CHANGED", tab: "pay" });
/** The line under the number. The button that goes on is described by it. */
const line = () => document.getElementById("pay-number-line")!;
const rates = { at: iso(NOW), dollarsPer: { XLM: 0.1, TRY: 0.02 } };
const type = (digits: string) =>
  act(async () => {
    for (const key of digits) window.dispatchEvent(new KeyboardEvent("keydown", { key }));
  });

describe("typing a number", () => {
  it("looks it up by itself, and lets the person go on once there is an answer", async () => {
    vi.useFakeTimers({ now: NOW });
    const page = await show(<PayScreen />, {
      state: run(pay, { type: "KEYPAD_CLEAR" }),
      sdk: { resolvePhone: async () => found({ mark: 12 }) },
    });
    await type(OWN_TYPED);
    expect(entryE164(page.state())).toBe(OWN);
    expect(line().textContent).toContain(words("pay.looking"));
    expect(page.find("pay.review")?.disabled).toBe(true);

    await act(() => vi.advanceTimersByTimeAsync(LOOKUP_DEBOUNCE_MS));
    expect(page.all('[data-slot="pictures"]')[0]?.getAttribute("aria-label")).toBe(
      picturesInWords(12, "en"),
    );
    await page.press("pay.review");
    expect(page.state().pay.tray.kind).toBe("confirm");
    expect(page.find("pay.review")).toBeNull();
  });

  it("tells somebody's own number from a made-up one", async () => {
    const at = async (attester?: string) => {
      const page = await show(<PayScreen />, { state: lookedUp(pay, foundInfo({ attester })) });
      expect(page.all('[data-slot="pictures"]')).not.toHaveLength(0);
      return page.says("number.confirmed");
    };
    expect(await at(TELEGRAM)).toBe(true);
    expect(await at("G-ATTESTER")).toBe(false);
    expect(await at()).toBe(false);
  });

  it("says of a practice number that it is one, to whoever looks it up", async () => {
    const at = async (attester: string) => {
      const state = lookedUp(pay, foundInfo({ attester }));
      const page = await show(<PayScreen />, { state, config: practising });
      expect(page.all('[data-slot="pictures"]')).not.toHaveLength(0);
      return [page.says("number.practice"), page.says("number.confirmed")];
    };
    expect(await at(PRACTICE)).toEqual([true, false]);
    expect(await at(TELEGRAM)).toEqual([false, true]);
    expect(await at("G-ATTESTER")).toEqual([false, false]);
  });

  it("says what is wrong only when no further digit can help", async () => {
    const at = async (national: string) => {
      const state = run(pay, { type: "ENTRY_PASTED", country: "GB", national });
      await show(<PayScreen />, { state });
      return line().querySelector("[data-tone]")?.getAttribute("data-tone") ?? "none";
    };
    expect(await at("")).toBe("none");
    expect(await at("7700")).toBe("quiet");
    expect(await at(`${OWN_TYPED}123`)).toBe("error");
    // The button is described by the same line, so a screen reader hears the reason.
    expect(document.querySelector('[aria-describedby="pay-number-line"]')).not.toBeNull();
  });

  it("ticks a number that somebody has, and no other", async () => {
    const ticked = async (state: State) => {
      const page = await show(<PayScreen />, { state });
      return page.all('[data-valid="true"]').length === 1;
    };
    expect(await ticked(lookedUp(pay))).toBe(true);
    expect(await ticked(pay)).toBe(false);
    for (const result of [
      { status: "none", path: "blind" },
      { status: "expired", path: "blind", expiredAt: iso(NOW) },
      { status: "invalid", path: "blind" },
      { status: "unavailable" },
    ] satisfies LookupResult[]) {
      expect(await ticked(lookedUp(pay, result)), result.status).toBe(false);
    }
  });

  it("says that the number it starts with is only a sample", async () => {
    const page = await show(<PayScreen />, { state: pay });
    expect(page.says("pay.prefilled.sample")).toBe(true);
    await type("7");
    expect(page.says("pay.prefilled.sample")).toBe(false);
  });
});

describe("the keys", () => {
  const keys = () => document.querySelector('[data-slot="keys"]')!;
  const shown = () => keys().getAttribute("data-shown") === "true" && !keys().hasAttribute("inert");
  const erase = () =>
    act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace" }));
    });

  it("are out of the way for a number that is there already, and come back when asked", async () => {
    const page = await show(<PayScreen />, { state: run(linkedState(), { type: "PAY_OWN" }) });
    expect(page.says("pay.prefilled.own")).toBe(true);
    expect(shown()).toBe(false);
    await page.press("pay.changeNumber");
    expect(shown()).toBe(true);
    expect(page.find("pay.changeNumber")).toBeNull();
    // The first key makes it another number.
    await type("7");
    expect(page.state().pay).toMatchObject({ national: "7", prefill: null });
    expect(shown()).toBe(true);
  });

  it("go once somebody has the number, and stay when nobody does", async () => {
    await show(<PayScreen />, { state: run(pay, { type: "KEYPAD_CLEAR" }) });
    expect(shown()).toBe(true);
    await show(<PayScreen />, { state: lookedUp(pay, { status: "none", path: "blind" }) });
    expect(shown()).toBe(true);
    const page = await show(<PayScreen />, { state: lookedUp(pay) });
    expect(shown()).toBe(false);
    // Another number brings them back, and one that is found sends them away again.
    await page.press("pay.changeNumber");
    expect(shown()).toBe(true);
    await erase();
    expect(shown()).toBe(true);
  });

  it("leave the button at the bottom edge of a phone once they are gone", async () => {
    onPhone();
    const atEdge = () => document.querySelector(".edge-action")?.textContent;
    const page = await show(<PayScreen />, { state: lookedUp(pay) });
    expect(atEdge()).toBe(words("pay.review"));
    // Over the keys it would be in the way.
    await page.press("pay.changeNumber");
    expect(atEdge()).toBeUndefined();
    expect(page.find("pay.review")).not.toBeNull();
  });

  it("listen to a real keyboard all the same", async () => {
    const page = await show(<PayScreen />, { state: lookedUp(pay) });
    expect(shown()).toBe(false);
    await erase();
    expect(page.state().pay.national).toBe(OWN_TYPED.slice(0, -1));
    expect(shown()).toBe(true);
  });
});

describe("paying one's own number", () => {
  it("says that the person plays the payer, while our test wallet pays", async () => {
    const own = run(linkedState(PASSKEY), { type: "PAY_OWN" });
    expect((await show(<PayScreen />, { state: own })).says("pay.asPayer")).toBe(true);
    const source = (from: "test" | "passkey"): State => ({
      ...own,
      wallets: { ...own.wallets, source: from },
    });
    expect((await show(<PayScreen />, { state: source("test") })).says("pay.asPayer")).toBe(true);
    // With their own wallet they do pay, and for any other number there is nothing to play.
    expect((await show(<PayScreen />, { state: source("passkey") })).says("pay.asPayer")).toBe(
      false,
    );
    expect((await show(<PayScreen />, { state: pay })).says("pay.asPayer")).toBe(false);
  });

  it("goes with the press that brings the keys, and not with the first one typed", async () => {
    const own = run(linkedState(PASSKEY), { type: "PAY_OWN" });
    const page = await show(<PayScreen />, { state: own });
    await page.press("pay.changeNumber");
    expect(page.state().pay.prefill).toBe("own");
    expect(page.says("pay.asPayer")).toBe(false);
  });
});

describe("the line under the number", () => {
  const shown = async (state: State) => {
    await show(<PayScreen />, { state });
    return line().textContent ?? "";
  };

  it("says who has it now, and whether that is the same person as last time", async () => {
    const { identifier } = recordInfo();
    const paid = (mark: number, owner: string): State => ({
      ...pay,
      people: { [identifier]: { mark, owner } },
    });
    const now = foundInfo({ mark: 12, owner: "wallet" });
    expect(await shown(lookedUp(pay, now))).toContain(words("pictures.theirs"));
    expect(await shown(lookedUp(paid(12, "wallet"), now))).toContain(words("pay.familiar.same"));
    expect(await shown(lookedUp(paid(12, "older wallet"), now))).toContain(
      words("pay.familiar.moved"),
    );
    expect(await shown(lookedUp(paid(11, "wallet"), now))).toContain(
      words("pay.familiar.someone-else"),
    );
  });

  it("knows the person's own number", async () => {
    const own = await shown(lookedUp(linkedState()));
    expect(own).toContain(words("pictures.mine"));
    expect(own).not.toContain(words("pictures.theirs"));
    const other = foundInfo({ identifier: "d".repeat(64) });
    expect(await shown(lookedUp(linkedState(), other))).toContain(words("pictures.theirs"));
  });

  it("asks again when it had no answer, with one press", async () => {
    const page = await show(<PayScreen />, { state: lookedUp(pay, { status: "unavailable" }) });
    await page.press("tray.failed.retry");
    expect(page.state().pay.lookup.status).toBe("looking");
  });

  it("says why nobody can be paid", async () => {
    vi.useFakeTimers({ now: NOW });
    const answers: Array<[LookupResult, string]> = [
      [{ status: "none", path: "blind" }, words("pay.lookup.none")],
      [{ status: "expired", path: "blind", expiredAt: iso(NOW) }, words("pay.lookup.expired")],
      [{ status: "conflict", path: "blind" }, words("pay.lookup.conflict")],
      [{ status: "unavailable" }, words("pay.lookup.unavailable")],
      [
        { status: "rate_limited", retryAfter: 75 },
        words("pay.lookup.rateLimited", { remaining: "1:15" }),
      ],
      [{ status: "invalid", path: "blind" }, words("pay.invalid")],
    ];
    for (const [result, text] of answers) {
      expect(await shown(lookedUp(pay, result)), result.status).toContain(text);
      expect(document.querySelector('[data-slot="pictures"]')).toBeNull();
    }
  });

  it("does not say that nobody has linked a number that the person has just turned off", async () => {
    const none = { status: "none", path: "blind" } as const;
    const off = await shown(lookedUp(unlinkedState(), none));
    expect(off).toContain(words("tray.outcome.none.afterOff"));
    expect(off).not.toContain(words("pay.lookup.none"));
    // Any other number that leads nowhere is not theirs.
    const other = lookedUp(unlinkedState(), none, FRIEND.slice(3));
    expect(await shown(other)).toContain(words("pay.lookup.none"));
  });
});

describe("how much, in what and from where", () => {
  it("is typed in dollars, with the money of the person's country beside it", async () => {
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["tr-TR"]);
    const page = await show(<PayScreen />, { state: pay, sdk: { fetchRates: async () => rates } });
    expect(page.says("pay.amount.about", { money: "₺50" })).toBe(true);
    await page.press("pay.amount.inc");
    expect(page.state().pay.amount).toBe(2);
    expect(page.says("pay.amount.about", { money: "₺100" })).toBe(true);
    // Without a rate there is nothing to compare with.
    expect((await show(<PayScreen />, { state: pay })).text()).not.toContain("₺");
  });

  it("can be typed, and what stands in the field is what is reviewed", async () => {
    const page = await show(<PayScreen />, { state: lookedUp(pay, found({ mark: 12 })) });
    const { country, national } = page.state().pay;
    await act(async () => page.all('[role="spinbutton"]')[0]!.click());
    await page.type("25");
    // The field still has the focus: on a phone, the press of a button does not take it away.
    expect(document.activeElement).toBe(page.all("input")[0]);
    await page.press("pay.review");
    expect(page.state().pay).toMatchObject({
      amount: 25,
      country,
      national,
      tray: { kind: "confirm" },
    });
  });

  it("says so when more is typed than there can be, and not after that", async () => {
    const most = { money: "$100" };
    const page = await show(<PayScreen />, { state: pay });
    await act(async () => page.all('[role="spinbutton"]')[0]!.click());
    await page.type("100");
    expect(page.says("pay.amount.most", most)).toBe(false);
    await page.type("250");
    expect(page.state().pay.amount).toBe(100);
    expect(page.all('[role="status"]').map((place) => place.textContent)).toContain(
      words("pay.amount.most", most),
    );
    await page.type("25");
    expect(page.says("pay.amount.most", most)).toBe(false);

    await page.type("250");
    await page.press("pay.amount.dec");
    expect(page.state().pay.amount).toBe(99);
    expect(page.says("pay.amount.most", most)).toBe(false);
  });

  it("goes back to how much that is, in the other money too", async () => {
    const most = { money: "$100" };
    const page = await show(<PayScreen />, { state: pay, sdk: { fetchRates: async () => rates } });
    await act(async () => page.all('[role="spinbutton"]')[0]!.click());
    await page.type("250");
    expect(page.says("pay.amount.most", most)).toBe(true);
    await page.press("pay.currency.change.USDC");
    expect(page.state().pay).toMatchObject({ amount: 100, currency: "XLM" });
    expect(page.says("pay.amount.most", most)).toBe(false);

    // Whoever pays in XLM reads both: the most there can be, and how much that is.
    await act(async () => page.all('[role="spinbutton"]')[0]!.click());
    await page.type("250");
    expect(page.says("pay.amount.most", most)).toBe(true);
    expect(page.says("pay.amount.about", { money: "1,000 XLM" })).toBe(true);
  });

  it("can be paid in XLM while there is a rate, and says how much that is", async () => {
    const without = await show(<PayScreen />, { state: pay });
    expect(without.find("pay.currency.change.USDC")).toBeNull();

    const page = await show(<PayScreen />, {
      state: run(pay, { type: "AMOUNT_CHANGED", amount: 5 }),
      sdk: { fetchRates: async () => rates },
    });
    await page.press("pay.currency.change.USDC");
    expect(page.state().pay.currency).toBe("XLM");
    expect(page.says("pay.amount.about", { money: "50 XLM" })).toBe(true);
    await page.press("pay.currency.change.XLM");
    expect(page.state().pay.currency).toBe("USDC");
  });

  it("names the wallet it comes from, and lets the person choose another", async () => {
    const page = await show(<PayScreen />, { state: linkedState(PASSKEY) });
    await page.press("source.from");
    await page.press("source.test");
    expect(page.state().wallets.source).toBe("test");
    expect(page.all('[role="dialog"]')).toHaveLength(0);

    await page.press("source.from");
    await page.press("source.own");
    await act(async () => page.all('[role="dialog"] li button')[0]!.click());
    expect(page.state().wallets).toMatchObject({ source: "own", connected: { id: OPTION.id } });
    expect(page.all('[role="dialog"]')).toHaveLength(0);
    expect(page.text()).toContain(OPTION.name);
    expect(page.text()).not.toContain(THEIRS.address);
  });

  it("takes a note, and says that anybody can read it", async () => {
    const page = await show(<PayScreen />, { state: pay });
    expect(page.all("textarea, input[type=text]")).toHaveLength(0);
    await page.press("note.add");
    expect(page.says("note.helper")).toBe(true);
    const noted = await show(<PayScreen />, {
      state: run(pay, { type: "NOTE_CHANGED", note: "Lunch" }),
    });
    expect(noted.find("note.add")).toBeNull();
    await noted.press("note.remove");
    expect(noted.state().pay.note).toBe("");
    expect(noted.find("note.add")).not.toBeNull();
  });
});
