import { describe, expect, it } from "vitest";
import { PLAIN_TERMS, formatMoney, fromUnits, payTerms, toUnits } from "./money";

describe("amounts", () => {
  it("are added up without float errors", () => {
    expect(toUnits("1.0000000")).toBe(10_000_000);
    expect(toUnits("0.1")).toBe(1_000_000);
    expect(toUnits("0.2") + toUnits("0.1")).toBe(3_000_000);
    expect(toUnits("not a number")).toBe(0);
    expect(fromUnits(toUnits("2.5000000"))).toBe(2.5);
  });

  it("are written the way people write money", () => {
    expect(formatMoney("5.0000000", "USDC")).toBe("$5");
    expect(formatMoney(1.5, "USDC")).toBe("$1.50");
    expect(formatMoney("1250", "USDC")).toBe("$1,250");
    expect(formatMoney("0.0000001", "USDC")).toBe("$0.0000001");
    expect(formatMoney("5.0000000", "XLM")).toBe("5 XLM");
    expect(formatMoney("2.5", "XLM")).toBe("2.5 XLM");
  });
});

describe("what payments can do", () => {
  it("follows from the settings", () => {
    expect(payTerms(null)).toBe(PLAIN_TERMS);
    const assets = [{ code: "XLM" }, { code: "USDC" }, { code: "OTHER" }];
    // Dollars first: that is what a new payment starts in.
    expect(payTerms({ assets })).toEqual({ currencies: ["USDC", "XLM"], noteBytes: 64 });
    expect(payTerms({ assets: assets.slice(0, 1) }).currencies).toEqual(["XLM"]);
  });
});
