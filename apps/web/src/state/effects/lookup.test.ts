import type { ResolveResult } from "@mergenpay/sdk";
import { describe, expect, it } from "vitest";
import { createInitialState, type LookupResult } from "../machine";
import {
  NOW,
  OWN,
  TELEGRAM,
  config,
  found,
  iso,
  recordInfo,
  run,
  setup,
  type World,
} from "../test-kit";

/** The app with OWN typed into Pay, and the look-up that the screen starts. */
function typed(world: World = {}) {
  const state = run(
    createInitialState(),
    { type: "TAB_CHANGED", tab: "pay" },
    { type: "ENTRY_PASTED", country: "GB", national: "7700900214" },
  );
  const app = setup({ ...world, state });
  return { app, look: () => app.effects.lookup(state.pay.seq, OWN) };
}

describe("looking a number up", () => {
  it("asks the blind way, checks the answer's key and reads the record from Stellar", async () => {
    const { app, look } = typed();
    await look();
    expect(app.sdk.resolvePhone).toHaveBeenCalledExactlyOnceWith(OWN, {
      attesterUrl: config.attesterUrl,
      pepperUrl: config.pepperUrl,
      lookupKey: config.lookupKey,
      directory: config.directory,
    });
  });

  it("keeps what the screens need of the record, and nothing else", async () => {
    const { app, look } = typed();
    await look();
    expect(app.state().pay.lookup).toEqual({
      status: "done",
      e164: OWN,
      seq: app.state().pay.seq,
      retryUntil: null,
      result: {
        status: "found",
        path: "blind",
        e164: OWN,
        record: recordInfo(),
        destination: recordInfo().owner,
      },
    });
  });

  it("keeps whose word a record goes by: the payment and the screens need it", async () => {
    const { app, look } = typed({
      sdk: { resolvePhone: async () => found({ attester: TELEGRAM }) },
    });
    await look();
    expect(app.state().pay.lookup).toMatchObject({ result: { record: { attester: TELEGRAM } } });
  });

  it("goes the open way when the blind service is switched off, and says so", async () => {
    const { app, look } = typed({
      config: { pepperUrl: "" },
      sdk: { resolvePhone: async () => ({ ...found(), path: "server" }) },
    });
    await look();
    expect(app.sdk.resolvePhone).toHaveBeenCalledWith(
      OWN,
      expect.objectContaining({ pepperUrl: undefined }),
    );
    expect(app.state().pay.lookup).toMatchObject({ result: { path: "server" } });
  });

  it("passes every other answer on as it is", async () => {
    const answers: Array<ResolveResult & LookupResult> = [
      { status: "none", path: "blind" },
      { status: "conflict", path: "blind" },
      { status: "invalid", path: "server" },
      { status: "expired", path: "blind", expiredAt: iso(NOW) },
      { status: "rate_limited", retryAfter: 20 },
      { status: "unavailable" },
    ];
    for (const answer of answers) {
      const { app, look } = typed({ sdk: { resolvePhone: async () => answer } });
      await look();
      expect(app.state().pay.lookup).toMatchObject({ status: "done", result: answer });
    }
  });

  it("calls a look-up that broke unavailable, never empty", async () => {
    const { app, look } = typed({
      sdk: { resolvePhone: () => Promise.reject(new Error("offline")) },
    });
    await look();
    expect(app.state().pay.lookup).toMatchObject({ result: { status: "unavailable" } });
  });
});
