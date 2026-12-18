// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { writeSaved } from "./device";
import { reducer } from "./machine";
import { startingState } from "./start";

afterEach(() => localStorage.clear());

describe("what the app starts with", () => {
  it("is the first screen for somebody new, on the tab they opened", () => {
    expect(startingState("mine")).toMatchObject({ tab: "mine", mine: { kind: "start" } });
    expect(startingState("pay")).toMatchObject({ tab: "pay", mine: { kind: "start" } });
  });

  it("finds the wallet that was made here before, on every tab", () => {
    writeSaved("passkey-1", null);
    for (const tab of ["mine", "pay", "activity"] as const) {
      expect(startingState(tab)).toMatchObject({ tab, mine: { kind: "locked", opening: false } });
    }
  });

  it("does not bring it back once the person goes on without it", () => {
    writeSaved("passkey-1", null);
    const without = reducer(startingState("mine"), { type: "OPEN_SKIPPED" });
    expect(without.mine).toEqual({ kind: "start" });
  });
});
