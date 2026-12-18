import { Account, Horizon, Keypair, StrKey } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { prepareTestDollars, readBalances } from "./balances";

const issuer = Keypair.random().publicKey();
const account = Keypair.random().publicKey();
const USDC = {
  code: "USDC",
  issuer,
  contractId: StrKey.encodeContract(new Uint8Array(32).fill(4)),
};
const horizon = new Horizon.Server("https://horizon.example");
const answers = (balances: unknown[]) =>
  vi.spyOn(horizon, "loadAccount").mockResolvedValue({ balances } as never);

afterEach(() => vi.restoreAllMocks());

describe("readBalances", () => {
  const native = { asset_type: "native", balance: "12.5000000" };

  it("gives XLM and each asset by its code, and 0 without a line for it", async () => {
    const line = { asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: issuer };
    answers([{ ...line, balance: "3.0000000" }, native]);
    expect(await readBalances({ horizon, account, assets: [USDC] })).toEqual({
      XLM: "12.5000000",
      USDC: "3.0000000",
    });
    // The same code from somebody else is another asset.
    answers([{ ...line, asset_issuer: account, balance: "9.0000000" }, native]);
    expect(await readBalances({ horizon, account, assets: [USDC] })).toMatchObject({ USDC: "0" });
  });

  it("is null for an account that does not exist, and throws when nobody could be asked", async () => {
    const load = vi.spyOn(horizon, "loadAccount");
    load.mockRejectedValue(Object.assign(new Error("404"), { response: { status: 404 } }));
    expect(await readBalances({ horizon, account, assets: [] })).toBeNull();
    load.mockRejectedValue(new Error("offline"));
    await expect(readBalances({ horizon, account, assets: [] })).rejects.toThrow("offline");
  });
});

describe("prepareTestDollars", () => {
  it("builds one trade at the best offer, and nothing when nobody is selling", async () => {
    vi.spyOn(horizon, "loadAccount").mockResolvedValue(new Account(account, "7") as never);
    const paths = vi.spyOn(horizon, "strictSendPaths");
    paths.mockReturnValue({
      call: async () => ({ records: [{ destination_amount: "500.0000000", path: [] }] }),
    } as never);
    const tx = await prepareTestDollars({ horizon, account, dollars: USDC });
    expect(tx?.operations).toMatchObject([
      { type: "pathPaymentStrictSend", sendAmount: "250.0000000", destMin: "475.0000000" },
    ]);
    paths.mockReturnValue({ call: async () => ({ records: [] }) } as never);
    expect(await prepareTestDollars({ horizon, account, dollars: USDC })).toBeNull();
  });
});
