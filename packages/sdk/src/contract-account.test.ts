import {
  Account,
  Address,
  Keypair,
  Networks,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildPayOperation } from "./checked-payment";
import { readContractBalances, readContractPayments, sendToContract } from "./contract-account";
import * as callModule from "./contract-call";
import { LATE_MS } from "./rpc";

// What a contract account holds and receives. The network is replaced; the real thing runs on
// testnet in the app's browser tests.
vi.mock("./contract-call", async (original) => ({
  ...(await original<typeof callModule>()),
  send: vi.fn(),
  simulate: vi.fn(),
}));
const send = vi.mocked(callModule.send);
const simulate = vi.mocked(callModule.simulate);

const contract = (byte: number) => StrKey.encodeContract(new Uint8Array(32).fill(byte));
const SMART = contract(1);
const PAY = contract(9);
const MANDATE = contract(8);
const XLM = contract(3);
const USDC = contract(4);
const assets = [
  { code: "XLM", contractId: XLM },
  { code: "USDC", contractId: USDC },
];
const HASH = "cd".repeat(32);
const payer = Keypair.random();
const target = { rpcUrl: "http://127.0.0.1:9" };
const address = (id: string) => new Address(id).toScVal();

afterEach(() => void vi.restoreAllMocks());

describe("what a contract account holds", () => {
  const read = () => readContractBalances({ ...target, account: SMART, assets });

  it("is asked of each token, and told in whole units", async () => {
    simulate.mockImplementation(async ({ contractId }, method, args) => {
      expect([method, scValToNative(args[0]!)]).toEqual(["balance", SMART]);
      return { kind: "value", value: contractId === XLM ? 12_345_000_000n : 0n };
    });
    expect(await read()).toEqual({ XLM: "1234.5", USDC: "0" });
  });

  it("is not guessed when a token does not answer", async () => {
    simulate.mockResolvedValue({ kind: "unavailable" });
    await expect(read()).rejects.toMatchObject({ reason: "unavailable" });
  });
});

describe("putting money into a contract account", () => {
  it("is a transfer in the token, from the one who sends it", async () => {
    send.mockResolvedValue({ hash: HASH });
    const transfer = { to: SMART, asset: { contractId: USDC }, amount: "100" };
    expect(await sendToContract(target, payer, transfer)).toEqual({ hash: HASH });
    const [, source, { body }, signer] = send.mock.lastCall!;
    expect([source, signer]).toEqual([payer.publicKey(), payer]);
    if (body.type !== "invokeHostFunction") throw new Error("not a call");
    const { hostFunction } = body.invokeHostFunctionOp;
    if (hostFunction.type !== "hostFunctionTypeInvokeContract") throw new Error("not a call");
    const { contractAddress, functionName, args } = hostFunction.invokeContract;
    expect(Address.fromScAddress(contractAddress).toString()).toBe(USDC);
    expect(functionName.toString()).toBe("transfer");
    expect(args.map((arg) => scValToNative(arg))).toEqual([payer.publicKey(), SMART, 10n ** 9n]);
  });
});

describe("what a contract account received", () => {
  const NOW = Date.parse("2026-12-17T12:00:00.000Z");
  const LATEST = 5_000_000;
  const at = (secondsAgo: number) => new Date(NOW - secondsAgo * 1000).toISOString();
  /** Where a server stopped reading: the number of the ledger, in the form servers give it. */
  const cursorAt = (ledger: number) => `${BigInt(ledger) << 32n}-0000000000`;
  const symbol = (name: string) => nativeToScVal(name, { type: "symbol" });

  /** The event of one payment of 5, by the contract that made it. */
  function event(over: {
    name?: string;
    token?: string;
    note?: string | null;
    at?: string;
  }): rpc.Api.EventResponse {
    const { name = "paid", token = USDC, note, at: closedAt = at(60) } = over;
    const value: [string, xdr.ScVal][] = [
      ["token", address(token)],
      ["amount", nativeToScVal(50_000_000n, { type: "i128" })],
    ];
    if (note !== undefined) value.push(["note", nativeToScVal(note)]);
    return {
      id: `${name}-${token}-${closedAt}`,
      txHash: HASH,
      ledgerClosedAt: closedAt,
      topic: [symbol(name), symbol("what"), address(payer.publicKey()), address(SMART)],
      value: xdr.ScVal.scvMap(
        value.map(([key, val]) => new xdr.ScMapEntry({ key: symbol(key), val })),
      ),
    } as rpc.Api.EventResponse;
  }

  /** The payment as it was sent: only there can its note be read. */
  function sentWith(note?: string): rpc.Api.GetTransactionResponse {
    const operation = buildPayOperation({
      payContractId: PAY,
      from: payer.publicKey(),
      identifier: "ab".repeat(32),
      attester: Keypair.random().publicKey(),
      assetId: USDC,
      amount: "5",
      to: SMART,
      acceptNewOwner: false,
      note,
    });
    const tx = new TransactionBuilder(new Account(payer.publicKey(), "1"), {
      fee: "100",
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(operation)
      .setTimeout(60)
      .build();
    return {
      status: rpc.Api.GetTransactionStatus.SUCCESS,
      envelopeXdr: tx.toEnvelope(),
    } as unknown as rpc.Api.GetTransactionResponse;
  }

  const getEvents = vi.fn<rpc.Server["getEvents"]>();
  const getTransaction = vi.fn<rpc.Server["getTransaction"]>();
  const answer = (events: rpc.Api.EventResponse[], stoppedAt = LATEST) =>
    ({ events, cursor: cursorAt(stoppedAt), latestLedger: LATEST }) as rpc.Api.GetEventsResponse;

  beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
    getEvents.mockReset().mockResolvedValue(answer([]));
    getTransaction.mockReset().mockResolvedValue(sentWith());
    vi.spyOn(rpc.Server.prototype, "getEvents").mockImplementation(getEvents);
    vi.spyOn(rpc.Server.prototype, "getTransaction").mockImplementation(getTransaction);
    vi.spyOn(rpc.Server.prototype, "getHealth").mockResolvedValue({
      status: "healthy",
      latestLedger: LATEST,
      oldestLedger: LATEST - 120_000,
      ledgerRetentionWindow: 120_000,
    } as rpc.Api.GetHealthResponse);
  });
  afterEach(() => void vi.useRealTimers());

  const read = (over: Partial<Parameters<typeof readContractPayments>[0]> = {}) =>
    readContractPayments({
      ...target,
      account: SMART,
      assets,
      payContractId: PAY,
      mandateContractId: MANDATE,
      since: at(600),
      ...over,
    });

  it("is every payment to it by number, with its note, whoever made it", async () => {
    getTransaction.mockResolvedValue(sentWith("Invoice 14"));
    getEvents.mockResolvedValue(
      answer([event({}), event({ name: "ran", note: "Rent", at: at(30) })]),
    );
    const { payments } = await read();
    const shared = { hash: HASH, from: payer.publicKey(), amount: "5", asset: "USDC" };
    expect(payments).toEqual([
      { id: `paid-${USDC}-${at(60)}`, at: at(60), memo: "Invoice 14", ...shared },
      { id: `ran-${USDC}-${at(30)}`, at: at(30), memo: "Rent", ...shared },
    ]);
    // It asks for the events that end in this account, of these two contracts and no others.
    const { filters } = getEvents.mock.lastCall![0];
    expect(filters.map((f) => f.contractIds)).toEqual([[PAY], [MANDATE]]);
    const topics = filters.flatMap((f) => f.topics ?? []);
    expect(topics.map(([name]) => scValToNative(xdr.ScVal.fromXdr(name!, "base64")))).toEqual([
      "paid",
      "ran",
      "spent",
    ]);
    for (const topic of topics)
      expect(scValToNative(xdr.ScVal.fromXdr(topic[3]!, "base64"))).toBe(SMART);
  });

  it("is a payment without its note when the note cannot be read", async () => {
    getEvents.mockResolvedValue(answer([event({})]));
    for (const found of [
      () => Promise.resolve(sentWith()),
      () => Promise.reject(new Error("offline")),
      () => Promise.resolve({ status: "NOT_FOUND" } as rpc.Api.GetTransactionResponse),
    ]) {
      getTransaction.mockImplementation(found);
      expect((await read()).payments).toMatchObject([{ amount: "5", memo: null }]);
    }
  });

  it("leaves out what came before the link, and money this app does not know", async () => {
    getEvents.mockResolvedValue(
      answer([event({ at: at(601) }), event({ token: contract(5) }), event({ at: at(599) })]),
    );
    expect((await read()).payments.map((payment) => payment.at)).toEqual([at(599)]);
  });

  it("reads on until the server has nothing more, and goes on from there next time", async () => {
    getEvents
      .mockResolvedValueOnce(answer([event({ at: at(500) })], LATEST - 100))
      .mockResolvedValueOnce(answer([event({ at: at(400) })]));
    const { payments, cursor } = await read();
    expect(payments).toHaveLength(2);
    // Ten minutes are 120 ledgers, and a few more so that none is missed.
    expect(getEvents.mock.calls[0]![0]).toMatchObject({ startLedger: LATEST - 132 });
    expect(getEvents.mock.calls[1]![0]).toMatchObject({ cursor: cursorAt(LATEST - 100) });

    getEvents.mockClear();
    expect(await read({ cursor })).toEqual({ payments: [], cursor });
    expect(getEvents).toHaveBeenCalledTimes(1);
    expect(getEvents.mock.lastCall![0]).not.toHaveProperty("startLedger");
  });

  it("does not ask for a time that the server no longer has", async () => {
    await read({ since: at(30 * 86_400) });
    expect(getEvents.mock.lastCall![0]).toMatchObject({ startLedger: LATEST - 120_000 + 1 });
  });

  it("is read in a few seconds also when one of the servers is slow", async () => {
    getEvents.mockResolvedValue(answer([event({})]));
    getTransaction.mockResolvedValue(sentWith("Invoice 14"));
    // The first question of each kind never gets an answer.
    const silent = () => new Promise<never>(() => {});
    vi.spyOn(rpc.Server.prototype, "getHealth").mockImplementationOnce(silent);
    getEvents.mockImplementationOnce(silent);
    getTransaction.mockImplementationOnce(silent);
    const seen = read();
    await vi.advanceTimersByTimeAsync(3 * LATE_MS);
    expect((await seen).payments).toMatchObject([{ amount: "5", memo: "Invoice 14" }]);
  });

  it("is not called empty when the server cannot be asked", async () => {
    getEvents.mockRejectedValue(new Error("offline"));
    await expect(read()).rejects.toMatchObject({ reason: "unavailable" });
  });
});
