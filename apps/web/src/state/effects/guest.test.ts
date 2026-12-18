import { beforeEach, describe, expect, it, vi } from "vitest";
import { addressOf, config, deferred, hashOf, keys, setup, watch } from "../test-kit";
import { clearGuestKeys, getPayerKey, hasGuestKeys } from "../wallets/key-vault";

beforeEach(clearGuestKeys);

describe("the test wallets", () => {
  it("are made once for everybody who asks, with test dollars for the one that pays", async () => {
    const app = setup();
    const phases = watch(app.store, (state) => state.guest.phase);
    const { ensureGuestKeys } = app.effects;
    expect(await Promise.all([ensureGuestKeys(), ensureGuestKeys()])).toEqual([true, true]);
    expect(await ensureGuestKeys()).toBe(true);
    expect(app.sdk.createGuestKeys).toHaveBeenCalledTimes(1);
    expect(app.sdk.createGuestKeys).toHaveBeenCalledWith(
      expect.objectContaining({
        horizonUrl: config.horizonUrl,
        friendbotUrl: config.friendbotUrl,
        fundProxyUrl: "/svc/attester/v1/dev/fund",
        dollars: config.pay.assets[1],
      }),
    );
    expect(phases).toEqual(["keys", "funding", "ready"]);
  });

  it("put only their public side into the state", async () => {
    const app = setup();
    await app.effects.ensureGuestKeys();
    expect(app.state().guest).toEqual({
      phase: "ready",
      owner: addressOf("owner"),
      payer: addressOf("payer"),
      dollars: true,
    });
    expect(getPayerKey()).toBe(keys.payer);
    expect(JSON.stringify(app.state())).not.toContain(keys.payer.secret());
  });

  it("are the same ones for a screen that was made again in this tab", async () => {
    await setup().effects.ensureGuestKeys();
    const again = setup();
    expect(await again.effects.ensureGuestKeys()).toBe(true);
    expect(again.sdk.createGuestKeys).not.toHaveBeenCalled();
    expect(again.state().guest).toMatchObject({ phase: "ready", payer: addressOf("payer") });
  });

  it("say that they have no dollars when nobody was selling any", async () => {
    const { owner, payer } = keys;
    const app = setup({
      sdk: {
        createGuestKeys: async () => ({ owner, payer, fundingHash: hashOf("0"), dollars: false }),
      },
    });
    await app.effects.ensureGuestKeys();
    expect(app.state().guest.dollars).toBe(false);
  });

  it("can be asked for again after they could not be made", async () => {
    const app = setup();
    vi.mocked(app.sdk.createGuestKeys).mockRejectedValueOnce(new Error("no money today"));
    expect(await app.effects.ensureGuestKeys()).toBe(false);
    expect(app.state().guest.phase).toBe("failed");
    expect(hasGuestKeys()).toBe(false);
    expect(await app.effects.ensureGuestKeys()).toBe(true);
    expect(app.state().guest.phase).toBe("ready");
  });

  it("are waited for, not made twice, when a button needs them early", async () => {
    const made =
      deferred<Awaited<ReturnType<ReturnType<typeof setup>["sdk"]["createGuestKeys"]>>>();
    const app = setup({ sdk: { createGuestKeys: () => made.promise } });
    const warmUp = app.effects.ensureGuestKeys();
    app.dispatch({ type: "SETUP_STARTED", how: "test" });
    const started = app.effects.setUp();
    const { owner, payer } = keys;
    made.resolve({ owner, payer, fundingHash: hashOf("0"), dollars: true });
    await Promise.all([warmUp, started]);
    expect(app.sdk.createGuestKeys).toHaveBeenCalledTimes(1);
    expect(app.state().mine.kind).toBe("linked");
  });
});
