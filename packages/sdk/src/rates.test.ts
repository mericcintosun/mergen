import { describe, expect, it } from "vitest";
import { amountForDollars, fetchRates } from "./rates";

const answer = (status: number, body: unknown) =>
  (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
const ask = (fetchImpl: typeof fetch) =>
  fetchRates({ attesterUrl: "https://numbers.example", fetch: fetchImpl });

describe("rates", () => {
  it("leaves out a currency without a usable rate", async () => {
    const body = { at: "2026-12-17T00:00:00Z", dollarsPer: { TRY: 0.0195, XLM: 0.113, ARS: 0 } };
    expect(await ask(answer(200, body))).toEqual({
      at: body.at,
      dollarsPer: { TRY: 0.0195, XLM: 0.113 },
    });
  });

  it("is null when there are none, and never throws", async () => {
    expect(await ask(answer(200, { at: "x", dollarsPer: {} }))).toBeNull();
    expect(await ask(answer(503, { error: "unavailable" }))).toBeNull();
    expect(
      await ask((async () => {
        throw new TypeError("offline");
      }) as unknown as typeof fetch),
    ).toBeNull();
  });
});

describe("amountForDollars", () => {
  it("rounds up at the seventh decimal, so nobody gets less than they were told", () => {
    expect(amountForDollars("5", 0.1133)).toBe("44.1306267");
    expect(amountForDollars("1", 3)).toBe("0.3333334");
    expect(amountForDollars("5", 0.5)).toBe("10");
    expect(amountForDollars("0.0000001", 1)).toBe("0.0000001");
    expect(amountForDollars("100000", 0.1)).toBe("1000000");
  });

  it("refuses what is not an amount or not a rate", () => {
    for (const [dollars, rate] of [
      ["0", 1],
      ["5", 0],
      ["abc", 1],
      ["5", Number.NaN],
    ] as const) {
      expect(() => amountForDollars(dollars, rate)).toThrow(RangeError);
    }
  });
});
