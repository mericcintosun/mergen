import { describe, expect, it } from "vitest";
import { amountFor, formatLocal, formatMoney, fromUnits, toUnits } from "./money";

const RATES = { XLM: 0.1134, TRY: 0.0195, EUR: 1.07 };

describe("amounts as they are written", () => {
  it("writes dollars and XLM the way a person does", () => {
    expect(formatMoney("5.0000000", "USDC")).toBe("$5");
    expect(formatMoney(1.5, "USDC")).toBe("$1.50");
    expect(formatMoney("1250", "USDC")).toBe("$1,250");
    expect(formatMoney("44.0900000", "XLM")).toBe("44.09 XLM");
  });

  it("follows the language of the page", () => {
    expect(formatMoney(1250.5, "USDC", "tr")).toBe("$1.250,50");
    expect(formatMoney("44.09", "XLM", "tr")).toBe("44,09 XLM");
  });

  it("says what it is worth in other money, rounded, and says nothing without a rate", () => {
    expect(formatLocal(5, "TRY", RATES, "tr")).toBe("₺256");
    expect(formatLocal(5, "EUR", RATES, "en")).toBe("€4.67");
    expect(formatLocal(5, "CLP", RATES)).toBeNull();
    expect(formatLocal(5, "TRY", undefined)).toBeNull();
  });

  it("writes money that shares the dollar's sign with its letters", () => {
    const rates = { MXN: 0.054, COP: 0.00025, ARS: 0.001, CAD: 0.72, BRL: 0.18, PEN: 0.27 };
    // "$5" and "about $92.59" would read as the same money.
    expect(formatLocal(5, "MXN", rates, "es-MX")).toBe("MXN\u00a092.59");
    expect(formatLocal(5, "COP", rates, "es-CO")).toBe("COP\u00a020.000");
    expect(formatLocal(5, "ARS", rates, "es-AR")).toBe("ARS\u00a05.000");
    expect(formatLocal(5, "MXN", rates, "en")).toBe("MXN\u00a092.59");
    expect(formatLocal(5, "CAD", rates, "en")).toBe("CAD\u00a06.94");
    // Money with a sign of its own keeps it.
    expect(formatLocal(5, "BRL", rates, "en")).toBe("R$27.78");
    expect(formatLocal(5, "PEN", rates, "es-PE")).toBe("S/\u00a018.52");
  });
});

describe("what leaves the wallet", () => {
  it("is the dollars themselves, or as much XLM as they are worth", () => {
    expect(amountFor(5, "USDC", undefined)).toBe("5");
    expect(amountFor(5, "XLM", RATES)).toBe("44.09");
    expect(Math.abs(44.09 * RATES.XLM - 5)).toBeLessThan(0.001);
  });

  it("is unknown without a rate that makes sense", () => {
    const useless: (Record<string, number> | undefined)[] = [
      undefined,
      {},
      { XLM: 0 },
      { XLM: Number.NaN },
    ];
    for (const rates of useless) {
      expect(amountFor(5, "XLM", rates)).toBeNull();
    }
  });
});

describe("sums of what arrived", () => {
  it("adds without float errors", () => {
    expect(fromUnits(toUnits("0.1") + toUnits("0.2"))).toBe(0.3);
    expect(toUnits("12.3456789")).toBe(123456789);
    expect(toUnits("nonsense")).toBe(0);
  });
});
