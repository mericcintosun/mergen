import { Networks } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addressOf } from "../test-kit";
import { walletKit } from "./kit";

/** What each wallet's module would do in this browser. Nothing is installed by default. */
const { browser, made } = vi.hoisted(() => {
  const moduleOf = (id: string) => ({
    productId: id,
    productName: `${id} wallet`,
    isAvailable: vi.fn(),
    getAddress: vi.fn(),
    getNetwork: vi.fn(),
    signTransaction: vi.fn(),
  });
  return {
    browser: {
      varial: moduleOf("varial"),
      rabet: moduleOf("rabet"),
      hana: moduleOf("hana"),
      onekey: moduleOf("onekey"),
    },
    /** A class whose objects are all the same one, so that a test can reach it. */
    made: (module: object) =>
      function () {
        return module;
      },
  };
});
vi.mock("@creit.tech/stellar-wallets-kit/modules/varial", () => ({
  VarialModule: made(browser.varial),
}));
vi.mock("@creit.tech/stellar-wallets-kit/modules/rabet", () => ({
  RabetModule: made(browser.rabet),
}));
vi.mock("@creit.tech/stellar-wallets-kit/modules/hana", () => ({
  HanaModule: made(browser.hana),
}));
vi.mock("@creit.tech/stellar-wallets-kit/modules/onekey", () => ({
  OneKeyModule: made(browser.onekey),
}));

beforeEach(() => {
  vi.resetAllMocks();
  for (const module of Object.values(browser)) module.isAvailable.mockResolvedValue(false);
});
afterEach(() => vi.useRealTimers());

/** A browser with this one wallet in it, already found. */
async function withVarial() {
  browser.varial.isAvailable.mockResolvedValue(true);
  await walletKit.findWallets();
  return browser.varial;
}

describe("the wallets in this browser", () => {
  it("are the ones that say they are there", async () => {
    expect(await walletKit.findWallets()).toEqual([]);
    browser.varial.isAvailable.mockResolvedValue(true);
    browser.hana.isAvailable.mockResolvedValue(true);
    browser.rabet.isAvailable.mockRejectedValue(new Error("broken"));
    expect(await walletKit.findWallets()).toEqual([
      { id: "varial", name: "varial wallet" },
      { id: "hana", name: "hana wallet" },
    ]);
  });

  it("do not include one that takes too long to say so", async () => {
    vi.useFakeTimers();
    browser.varial.isAvailable.mockReturnValue(new Promise(() => {}));
    browser.hana.isAvailable.mockResolvedValue(true);
    const found = walletKit.findWallets();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await found).toEqual([{ id: "hana", name: "hana wallet" }]);
  });

  it("can be asked only after they were found", async () => {
    await walletKit.findWallets();
    await expect(walletKit.connect("varial")).rejects.toThrow("not found");
  });
});

describe("asking one of them", () => {
  it("takes only a real address from it", async () => {
    const varial = await withVarial();
    varial.getAddress.mockResolvedValueOnce({ address: addressOf("own") });
    expect(await walletKit.connect("varial")).toEqual({ address: addressOf("own") });
    for (const address of [undefined, "", "G123", addressOf("own").toLowerCase()]) {
      varial.getAddress.mockResolvedValueOnce({ address });
      await expect(walletKit.connect("varial")).rejects.toThrow();
    }
  });

  it("knows its network when the wallet can say, and holds nothing up when it cannot", async () => {
    vi.useFakeTimers();
    const varial = await withVarial();
    varial.getNetwork.mockResolvedValueOnce({ networkPassphrase: Networks.PUBLIC });
    expect(await walletKit.network("varial")).toBe(Networks.PUBLIC);
    varial.getNetwork.mockRejectedValueOnce(new Error("not supported"));
    expect(await walletKit.network("varial")).toBeNull();
    varial.getNetwork.mockReturnValueOnce(new Promise(() => {}));
    const slow = walletKit.network("varial");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await slow).toBeNull();
  });

  it("always asks it to sign for the test network, with the account it gave", async () => {
    const varial = await withVarial();
    varial.signTransaction.mockResolvedValueOnce({ signedTxXdr: "signed" });
    expect(await walletKit.sign("varial", "AAAA", addressOf("own"))).toBe("signed");
    expect(varial.signTransaction).toHaveBeenCalledWith("AAAA", {
      address: addressOf("own"),
      networkPassphrase: Networks.TESTNET,
    });
    varial.signTransaction.mockResolvedValueOnce({});
    await expect(walletKit.sign("varial", "AAAA", addressOf("own"))).rejects.toThrow();
  });
});
