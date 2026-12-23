import { describe, expect, it } from "vitest";
import { createInitialState } from "../machine";
import { NOW, config, iso, setup } from "../test-kit";

describe("the live rates", () => {
  it("are read from the number service", async () => {
    const rates = { at: iso(NOW), dollarsPer: { XLM: 0.1, TRY: 0.02 } };
    const app = setup({ sdk: { fetchRates: async () => rates } });
    await app.effects.readRates();
    expect(app.sdk.fetchRates).toHaveBeenCalledWith({ attesterUrl: config.attesterUrl });
    expect(app.state().rates).toEqual(rates);
  });

  it("stay as they were when there is no answer", async () => {
    const rates = { at: iso(NOW), dollarsPer: { XLM: 0.1 } };
    for (const fetchRates of [async () => null, () => Promise.reject(new Error("offline"))]) {
      const app = setup({ state: { ...createInitialState(), rates }, sdk: { fetchRates } });
      await app.effects.readRates();
      expect(app.state().rates).toBe(rates);
    }
  });
});
