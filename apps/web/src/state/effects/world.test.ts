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

describe("what is switched on here", () => {
  const ownNumbers = async (answer: () => Promise<Response>) => {
    const app = setup({ fetch: answer });
    await app.effects.readOptions();
    return { offered: app.state().ownNumbers, app };
  };

  it("offers a person's own number only when the service says yes", async () => {
    const yes = await ownNumbers(async () => Response.json({ telegram: true }));
    expect(yes.offered).toBe(true);
    expect(yes.app.request.mock.calls[0]?.[0]).toBe("/svc/attester/v1/options");
    for (const body of [{ telegram: false }, {}, { telegram: "yes" }]) {
      expect((await ownNumbers(async () => Response.json(body))).offered).toBe(false);
    }
  });

  it("offers made-up numbers when the service does not answer", async () => {
    const offline = await ownNumbers(() => Promise.reject(new Error("offline")));
    expect(offline.offered).toBe(false);
    const words = await ownNumbers(async () => new Response("<html>", { status: 502 }));
    expect(words.offered).toBe(false);
  });
});
