import { Address, Keypair, StrKey, nativeToScVal, scValToNative } from "@stellar/stellar-sdk";
import { hexToBytes } from "@mergenpay/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { allowAssistant, leftInBudget, readBudget, spendAsAssistant } from "./assistant";
import * as callModule from "./contract-call";
import { createOrder, readOrders, runOrder, stopOrder } from "./orders";

// The calls to the mandate contract and what its answers mean. The network is replaced.
vi.mock("./contract-call", async (original) => ({
  ...(await original<typeof callModule>()),
  send: vi.fn(),
  simulate: vi.fn(),
}));
const send = vi.mocked(callModule.send);
const simulate = vi.mocked(callModule.simulate);

const contract = (byte: number) => StrKey.encodeContract(new Uint8Array(32).fill(byte));
const MANDATE = contract(8);
const USDC = contract(4);
const IDENTIFIER = "ab".repeat(32);
const HASH = "cd".repeat(32);
// Larger than a JavaScript number can hold exactly.
const ID = "18446744073709551557";
const attester = Keypair.random().publicKey();
const payer = Keypair.random();
const assistant = Keypair.random();
const places = {
  attesterUrl: "https://numbers.example",
  directory: { rpcUrl: "http://127.0.0.1:9", contractId: contract(7), attester },
  mandateContractId: MANDATE,
};

function sent() {
  const [, source, operation] = send.mock.lastCall!;
  if (operation.body.type !== "invokeHostFunction") throw new Error("not a call");
  const { hostFunction } = operation.body.invokeHostFunctionOp;
  if (hostFunction.type !== "hostFunctionTypeInvokeContract") throw new Error("not a call");
  const { contractAddress, functionName, args } = hostFunction.invokeContract;
  return {
    source,
    contract: Address.fromScAddress(contractAddress).toString(),
    name: functionName.toString(),
    args: args.map((a) => scValToNative(a) as unknown),
  };
}

beforeEach(() => {
  send
    .mockReset()
    .mockResolvedValue({ hash: HASH, returned: nativeToScVal(BigInt(ID), { type: "u64" }) });
  simulate.mockReset();
});

describe("a standing order", () => {
  const order = {
    ...places,
    from: payer.publicKey(),
    signer: payer,
    identifier: IDENTIFIER,
    mark: 4_000_000_000,
    assetId: USDC,
    amount: "50",
    everySeconds: 2_592_000,
    times: 6,
    firstAt: 0,
  };

  it("names the person, the amount and the times, and gets its id from the ledger", async () => {
    expect(await createOrder({ ...order, note: "Rent" })).toEqual({ id: ID, hash: HASH });
    const { source, contract: called, name, args } = sent();
    expect([source, called, name]).toEqual([payer.publicKey(), MANDATE, "order"]);
    expect(args.slice(0, 2)).toEqual([payer.publicKey(), attester]);
    expect(args.slice(3)).toEqual([4_000_000_000, USDC, 500_000_000n, 2_592_000n, 6, 0n, "Rent"]);
  });

  it("can be triggered by anybody and stopped by its id", async () => {
    await runOrder({ ...places, id: ID, from: assistant.publicKey(), signer: assistant });
    expect(sent()).toMatchObject({
      source: assistant.publicKey(),
      name: "run",
      args: [BigInt(ID)],
    });
    await stopOrder({ ...places, id: ID, from: payer.publicKey(), signer: payer });
    expect(sent()).toMatchObject({ source: payer.publicKey(), name: "stop" });
    await expect(
      stopOrder({ ...places, id: "not-an-id", from: payer.publicKey(), signer: payer }),
    ).rejects.toMatchObject({ reason: "stopped" });
  });

  it("is read back in plain values, the next one due first", async () => {
    const stored = (nextAt: bigint, note: string | null) => ({
      from: payer.publicKey(),
      attester,
      identifier: hexToBytes(IDENTIFIER),
      mark: 7,
      token: USDC,
      amount: 15_000_000n,
      every_secs: 60n,
      left: 3,
      next_at: nextAt,
      note,
    });
    simulate.mockImplementation(async (_cfg, method, args) => {
      if (method === "orders_of") return { kind: "value", value: [2n, 1n, 3n] };
      const id = scValToNative(args[0]!) as bigint;
      // The third one ran out between the two questions.
      const value = id === 1n ? stored(100n, null) : id === 2n ? stored(200n, "Rent") : undefined;
      return { kind: "value", value };
    });
    expect(await readOrders({ ...places, from: payer.publicKey() })).toEqual([
      {
        id: "1",
        identifier: IDENTIFIER,
        mark: 7,
        assetId: USDC,
        amount: "1.5",
        everySeconds: 60,
        left: 3,
        nextAt: 100,
        note: null,
      },
      expect.objectContaining({ id: "2", nextAt: 200, note: "Rent" }),
    ]);
    simulate.mockResolvedValue({ kind: "unavailable" });
    await expect(readOrders({ ...places, from: payer.publicKey() })).rejects.toMatchObject({
      reason: "unavailable",
    });
  });
});

describe("a budget for an assistant", () => {
  it("names the people, the limit and the end", async () => {
    const budget = await allowAssistant({
      ...places,
      from: payer.publicKey(),
      signer: payer,
      spender: assistant.publicKey(),
      people: [{ identifier: IDENTIFIER, mark: 7 }],
      assetId: USDC,
      limit: "20",
      windowSeconds: 604_800,
      until: 1_900_000_000,
    });
    expect(budget).toEqual({ id: ID, hash: HASH });
    const { name, args } = sent();
    expect(name).toBe("allow");
    expect(args.slice(0, 3)).toEqual([payer.publicKey(), assistant.publicKey(), attester]);
    expect(args[3]).toEqual([{ identifier: expect.anything() as unknown, mark: 7 }]);
    expect(args.slice(4)).toEqual([USDC, 200_000_000n, 604_800n, 1_900_000_000n]);
  });

  it("does not end where the contract could count the periods two ways", async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000 });
    const end = async (seconds: number) => {
      await allowAssistant({
        ...places,
        from: payer.publicKey(),
        signer: payer,
        spender: assistant.publicKey(),
        people: [{ identifier: IDENTIFIER, mark: 7 }],
        assetId: USDC,
        limit: "20",
        windowSeconds: 86_400,
        until: 1_800_000_000 + seconds,
      });
      return Number(sent().args[7]) - 1_800_000_000;
    };
    try {
      // One day and a half is one or two days, depending on the second it is counted in.
      expect(await end(1.5 * 86_400)).toBe(1.5 * 86_400 - 60);
      expect(await end(1.5 * 86_400 - 5)).toBe(1.5 * 86_400 - 65);
      expect(await end(2 * 86_400)).toBe(2 * 86_400);
      expect(await end(1.5 * 86_400 + 60)).toBe(1.5 * 86_400 + 60);
    } finally {
      vi.useRealTimers();
    }
  });

  it("is spent with the assistant's own signature", async () => {
    await spendAsAssistant({
      ...places,
      id: ID,
      spender: assistant.publicKey(),
      signer: assistant,
      identifier: IDENTIFIER,
      amount: "4.5",
    });
    expect(sent()).toMatchObject({ source: assistant.publicKey(), name: "spend" });
    expect(sent().args.slice(2)).toEqual([45_000_000n, null]);
  });

  it("says what is left in the window", async () => {
    const value = {
      from: payer.publicKey(),
      spender: assistant.publicKey(),
      attester,
      people: [{ identifier: hexToBytes(IDENTIFIER), mark: 7 }],
      token: USDC,
      limit: 200_000_000n,
      window_secs: 100n,
      until: 2_000n,
      most: 2_000_000_000n,
      spent: 80_000_000n,
      recent: [
        { at: 900n, amount: 50_000_000n },
        { at: 990n, amount: 30_000_000n },
      ],
    };
    simulate.mockResolvedValue({ kind: "value", value });
    const budget = await readBudget({ ...places, id: ID });
    expect(budget).toMatchObject({ limit: "20", windowSeconds: 100, until: 2000 });
    expect(budget).toMatchObject({ total: "200", spent: "8" });
    expect(budget?.people).toEqual([{ identifier: IDENTIFIER, mark: 7 }]);
    expect(leftInBudget(budget!, 995)).toBe("12");
    expect(leftInBudget(budget!, 1000)).toBe("17"); // the first payment is out of the window
    expect(leftInBudget(budget!, 2000)).toBe("0"); // it has ended
    expect(leftInBudget({ ...budget!, spent: "199" }, 1000)).toBe("1"); // near the most in all
    expect(leftInBudget({ ...budget!, recent: [], spent: "0" }, 1000)).toBe("20");
    simulate.mockResolvedValue({ kind: "value", value: undefined });
    expect(await readBudget({ ...places, id: ID })).toBeNull();
  });
});
