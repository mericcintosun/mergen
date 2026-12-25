import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { Keypair } from "@stellar/stellar-sdk";
import * as sdk from "@mergenpay/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AssistantFile } from "./files";
import { createServer, whoIs } from "./server";
import { paymentStatus } from "./status";

// A real MCP client talks to the server in this process. Only the calls to Stellar are
// replaced; `examples/mcp` runs the same tools on the test network. Fictional numbers only.
vi.mock("@mergenpay/sdk", async (original) => ({
  ...(await original<typeof sdk>()),
  readBudget: vi.fn(),
  resolvePhone: vi.fn(),
  spendAsAssistant: vi.fn(),
}));
vi.mock("./status", () => ({ paymentStatus: vi.fn() }));
const status = vi.mocked(paymentStatus);
const readBudget = vi.mocked(sdk.readBudget);
const resolvePhone = vi.mocked(sdk.resolvePhone);
const spend = vi.mocked(sdk.spendAsAssistant);

const IDENTIFIER = "ab".repeat(32);
const HASH = "cd".repeat(32);
const key = Keypair.random();
const file: AssistantFile = {
  network: "testnet",
  secret: key.secret(),
  budgetId: "7",
  asset: "USDC",
  people: [{ name: "Ada", number: "+447700900214", identifier: IDENTIFIER, mark: 46 * 128 }],
};
const now = Math.floor(Date.now() / 1000);
const budget: sdk.AssistantBudget = {
  id: "7",
  from: Keypair.random().publicKey(),
  spender: key.publicKey(),
  people: [{ identifier: IDENTIFIER, mark: 46 * 128 }],
  assetId: "C",
  limit: "20",
  windowSeconds: 7 * 86_400,
  total: "80",
  spent: "5",
  until: now + 30 * 86_400,
  recent: [{ at: now - 60, amount: "5" }],
};
const recordOf = (mark: number): sdk.RecordView => ({
  identifier: IDENTIFIER,
  owner: Keypair.random().publicKey(),
  source: "demo",
  claimedAt: "2026-12-14T10:00:00.000Z",
  ownerSince: "2026-12-14T10:00:00.000Z",
  expiresAt: "2027-12-14T10:00:00.000Z",
  mark,
  markSince: "2026-12-14T10:00:00.000Z",
  store: "stellar",
  identifierMode: "bls",
});
const found = (mark: number) =>
  resolvePhone.mockResolvedValue({
    status: "found",
    path: "blind",
    e164: "+447700900214",
    record: recordOf(mark),
    destination: "G",
  });

async function connect(
  assistant: () => Promise<AssistantFile | null> = async () => file,
  options?: { answerWithinMs?: number; giveUpAfterMs?: number },
) {
  const client = new Client({ name: "test", version: "1.0.0" });
  const [ours, theirs] = InMemoryTransport.createLinkedPair();
  await createServer(assistant, undefined, options).connect(theirs);
  await client.connect(ours);
  return async (name: string, args: Record<string, unknown> = {}, signal?: AbortSignal) => {
    const result = await client.callTool({ name, arguments: args }, { signal });
    const [first] = result.content as { type: string; text: string }[];
    return { text: first!.text, data: result.structuredContent, isError: result.isError === true };
  };
}

beforeEach(() => {
  readBudget.mockReset().mockResolvedValue(budget);
  spend.mockReset().mockResolvedValue({ hash: HASH });
  found(46 * 128);
});

describe("the assistant's tools", () => {
  it("are four, and only one of them can spend", async () => {
    const client = new Client({ name: "test", version: "1.0.0" });
    const [ours, theirs] = InMemoryTransport.createLinkedPair();
    await createServer(async () => file).connect(theirs);
    await client.connect(ours);
    const { tools } = await client.listTools();
    expect(tools.map((t) => [t.name, t.annotations?.readOnlyHint])).toEqual([
      ["list_people", true],
      ["find_person", true],
      ["pay_person", false],
      ["payment_status", true],
    ]);
    expect(JSON.stringify(tools)).not.toContain(key.secret());
  });

  it("say who may be paid and what is left", async () => {
    const call = await connect();
    const { text, data } = await call("list_people");
    expect(text).toContain("May pay: Ada (+447700900214). 15 USDC of 20 USDC left for any 7 days");
    expect(data).toMatchObject({ left: "15", limit: "20" });
    readBudget.mockResolvedValue(null);
    expect((await call("list_people")).text).toContain("no budget any more");
  });

  it("say how to begin before anything is set up, and notice when it is", async () => {
    let here: AssistantFile | null = null;
    const call = await connect(async () => here);
    expect((await call("list_people")).text).toContain("npx @mergenpay/mcp setup");
    const refused = await call("pay_person", { person: "Ada", amount: "1" });
    expect(refused).toMatchObject({ isError: true, data: { reason: "not_set_up" } });
    expect((await call("find_person", { person: "+447700900214" })).data).toMatchObject({
      linked: true,
      inBudget: false,
    });
    here = file;
    expect((await call("list_people")).text).toContain("May pay: Ada");
  });

  it("show the pictures of a person, and say when somebody else has the number", async () => {
    const call = await connect();
    expect((await call("find_person", { person: "ada" })).text).toContain(
      "Pictures: fox, moon, fox.",
    );
    found(5);
    const changed = await call("find_person", { person: "+44 7700 900214" });
    expect(changed.text).toContain("Somebody else has the number now");
    expect(changed.data).toMatchObject({ linked: true, inBudget: false });
    resolvePhone.mockResolvedValue({ status: "none", path: "blind" });
    expect((await call("find_person", { person: "+447700900999" })).text).toBe(
      "Nobody has linked this number.",
    );
  });

  it("pay a person of the budget, with the assistant's own key", async () => {
    const call = await connect();
    const { text, data } = await call("pay_person", { person: "Ada", amount: "4.50", note: "Tea" });
    expect(text).toContain("Paid 4.50 USDC to Ada.");
    expect(data).toMatchObject({ status: "paid", hash: HASH });
    expect(spend).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "7",
        spender: key.publicKey(),
        identifier: IDENTIFIER,
        amount: "4.50",
        note: "Tea",
      }),
    );
  });

  it("pay nobody else, and nothing that is not an amount", async () => {
    const call = await connect();
    const stranger = await call("pay_person", { person: "+447700900300", amount: "1" });
    expect(stranger).toMatchObject({ isError: true });
    expect(stranger.text).toBe(
      'Nothing was sent. "+447700900300" is not in the budget. It has: Ada.',
    );
    for (const amount of ["-1", "1e3", "all of it", "1.23456789"]) {
      expect((await call("pay_person", { person: "Ada", amount })).isError).toBe(true);
    }
    expect(spend).not.toHaveBeenCalled();
  });

  it("pass on what Stellar refused, in a sentence for the user", async () => {
    const call = await connect();
    for (const [reason, words] of [
      ["over_limit", "more than the budget allows"],
      ["person_changed", "Somebody else has Ada's number now"],
      ["not_found", "not linked to a wallet any more"],
      ["stopped", "The budget has ended"],
    ] as const) {
      spend.mockRejectedValue(new sdk.MergenError(reason));
      const refused = await call("pay_person", { person: "Ada", amount: "1" });
      expect(refused).toMatchObject({ isError: true, data: { reason } });
      expect(refused.text).toMatch(/^Nothing was sent\. /);
      expect(refused.text).toContain(words);
    }
  });

  it("say that the fee is gone when a ledger took the payment and refused it", async () => {
    const call = await connect();
    spend.mockRejectedValue(new sdk.MergenError("failed", null, HASH));
    const refused = await call("pay_person", { person: "Ada", amount: "1" });
    expect(refused).toMatchObject({ isError: true, data: { reason: "failed" } });
    expect(refused.text).toMatch(/^Not paid\. .*Nothing moved except the fee/);

    status.mockResolvedValue({ status: "failed", ledgerTime: now });
    const later = await call("payment_status", { hash: HASH });
    expect(later.text).toContain("No money moved, except the network fee.");
  });

  it("never let an unknown outcome look like a failure", async () => {
    const call = await connect();
    spend.mockRejectedValue(new sdk.MergenError("timeout", null, HASH));
    const unknown = await call("pay_person", { person: "Ada", amount: "1" });
    expect(unknown).toMatchObject({ isError: false, data: { status: "unknown", hash: HASH } });
    expect(unknown.text).toContain("Do not pay again");
  });

  it("send no other payment until it is known how the last one ended", async () => {
    const call = await connect();
    const ada = { person: "Ada", amount: "1" };
    spend.mockRejectedValueOnce(new sdk.MergenError("timeout", null, HASH));
    await call("pay_person", ada);
    const gaveUpAt = Math.floor(Date.now() / 1000);

    // Stellar cannot be asked, and then a server answers that is behind.
    for (const noAnswer of [
      () => Promise.reject(new Error("timeout of 15000 ms exceeded")),
      () => Promise.resolve({ status: "unknown", ledgerTime: gaveUpAt - 60 } as const),
    ]) {
      status.mockImplementation(noAnswer);
      const asked = await call("payment_status");
      expect(asked).toMatchObject({ isError: false, data: { status: "unknown", hash: HASH } });
      expect(asked.text).toContain("do not pay again");
      const again = await call("pay_person", ada);
      expect(again).toMatchObject({ isError: true, data: { reason: "earlier_payment_open" } });
      expect(again.text).toContain("it is not known yet how it ended");
    }
    expect(spend).toHaveBeenCalledTimes(1);

    status.mockResolvedValue({ status: "paid", ledgerTime: gaveUpAt });
    expect((await call("payment_status")).text).toContain("It went through.");
    expect((await call("payment_status")).data).toMatchObject({ status: "none" });
    expect((await call("pay_person", ada)).data).toMatchObject({ status: "paid" });
    expect(spend).toHaveBeenCalledTimes(2);
  });

  it("go on when no ledger took the last payment, also when they are asked by its hash", async () => {
    const call = await connect();
    const ada = { person: "Ada", amount: "1" };
    spend.mockRejectedValueOnce(new sdk.MergenError("timeout", null, HASH));
    await call("pay_person", ada);
    status.mockResolvedValue({ status: "unknown", ledgerTime: Math.floor(Date.now() / 1000) + 60 });
    // The end of another payment says nothing about this one.
    status.mockResolvedValueOnce({ status: "paid", ledgerTime: 0 });
    await call("payment_status", { hash: "ef".repeat(32) });
    expect((await call("pay_person", ada)).data).toMatchObject({ reason: "earlier_payment_open" });
    const ended = await call("payment_status", { hash: HASH });
    expect(ended.data).toMatchObject({ status: "not_paid", reason: "not_included" });
    expect((await call("pay_person", ada)).data).toMatchObject({ status: "paid" });
  });
});

describe("a payment that takes longer than a host waits for a tool", () => {
  /** A payment that Stellar decides when the test says so. */
  function slowPayment() {
    let end!: (value: { hash: string }) => void;
    spend.mockImplementation(() => new Promise((resolve) => (end = resolve)));
    return { end: () => end({ hash: HASH }) };
  }
  const ada = { person: "Ada", amount: "1.5" };

  it("is answered in time, and is not sent a second time while it is on its way", async () => {
    const payment = slowPayment();
    const call = await connect(undefined, { answerWithinMs: 20 });
    const first = await call("pay_person", ada);
    expect(first).toMatchObject({ isError: false, data: { status: "unknown" } });
    expect(first.text).toContain("Do not pay again");

    // A model that tries again all the same.
    const again = await call("pay_person", ada);
    expect(again).toMatchObject({ isError: true, data: { reason: "earlier_payment_open" } });
    expect(again.text).toMatch(/^Nothing was sent\. /);
    expect((await call("payment_status")).text).toContain("still on its way");
    expect(spend).toHaveBeenCalledTimes(1);

    payment.end();
    await vi.waitFor(async () => {
      const ended = await call("payment_status");
      expect(ended.data).toMatchObject({ status: "paid", hash: HASH });
      expect(ended.text).toContain("Paid 1.5 USDC to Ada. It went through.");
    });
    expect((await call("payment_status")).data).toMatchObject({ status: "none" });

    spend.mockResolvedValue({ hash: HASH });
    expect((await call("pay_person", ada)).data).toMatchObject({ status: "paid" });
    expect(spend).toHaveBeenCalledTimes(2);
  });

  it("tells a model that pays again how the first one ended, and sends nothing", async () => {
    const payment = slowPayment();
    const call = await connect(undefined, { answerWithinMs: 20 });
    await call("pay_person", ada);
    payment.end();
    await new Promise((resolve) => setTimeout(resolve, 10));

    const again = await call("pay_person", ada);
    expect(again).toMatchObject({ isError: true, data: { reason: "earlier_payment_ended" } });
    expect(again.text).toContain("Nothing new was sent.");
    expect(again.text).toContain("Paid 1.5 USDC to Ada. It went through.");
    expect(spend).toHaveBeenCalledTimes(1);

    // A second payment that the user does want goes through on the next call.
    spend.mockResolvedValue({ hash: HASH });
    expect((await call("pay_person", ada)).data).toMatchObject({ status: "paid" });
    expect(spend).toHaveBeenCalledTimes(2);
  });

  it("does not keep the others out for ever when one never answers", async () => {
    slowPayment();
    const call = await connect(undefined, { answerWithinMs: 10, giveUpAfterMs: 40 });
    await call("pay_person", ada);
    expect((await call("pay_person", ada)).data).toMatchObject({ reason: "earlier_payment_open" });
    await new Promise((resolve) => setTimeout(resolve, 60));

    const gaveUp = await call("payment_status");
    expect(gaveUp.data).toMatchObject({ status: "unknown" });
    expect(gaveUp.text).toContain("not known whether it was sent");
    expect(gaveUp.text).toContain("list_people");

    spend.mockResolvedValue({ hash: HASH });
    expect((await call("pay_person", ada)).data).toMatchObject({ status: "paid" });
  });

  it("is not forgotten when the host stops waiting while the budget is being read", async () => {
    const call = await connect(undefined, { answerWithinMs: 1_000 });
    readBudget.mockImplementation(() => new Promise(() => undefined));
    const host = new AbortController();
    const first = call("pay_person", ada, host.signal);
    await vi.waitFor(() => expect(readBudget).toHaveBeenCalled());
    host.abort();
    await expect(first).rejects.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 20));

    const again = await call("pay_person", ada);
    expect(again).toMatchObject({ isError: true, data: { reason: "earlier_payment_ended" } });
    expect(again.text).toContain("Paid 1.5 USDC to Ada. It went through.");
    expect(spend).toHaveBeenCalledTimes(1);
  });

  it("is told in time, also when nobody says what is left of the budget", async () => {
    const call = await connect(undefined, { answerWithinMs: 20 });
    readBudget.mockImplementation(() => new Promise(() => undefined));
    const paid = await call("pay_person", ada);
    expect(paid).toMatchObject({ isError: false, data: { status: "paid", hash: HASH } });
    expect(paid.text).not.toContain("left for");
    // It has been told, so the next one goes out.
    expect((await call("pay_person", ada)).data).toMatchObject({ status: "paid" });
    expect(spend).toHaveBeenCalledTimes(2);
  });

  it("keeps the next one waiting when nobody read the answer about its end", async () => {
    const call = await connect();
    spend.mockRejectedValueOnce(new sdk.MergenError("timeout", null, HASH));
    await call("pay_person", ada);
    let tell!: () => void;
    const paid = { status: "paid", ledgerTime: Math.floor(Date.now() / 1000) } as const;
    status
      .mockReset()
      .mockImplementation(() => new Promise((resolve) => (tell = () => resolve(paid))));
    const host = new AbortController();
    const asked = call("payment_status", {}, host.signal);
    await vi.waitFor(() => expect(status).toHaveBeenCalled());
    host.abort();
    await expect(asked).rejects.toThrow();
    tell();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect((await call("pay_person", ada)).data).toMatchObject({ reason: "earlier_payment_open" });

    status.mockResolvedValue(paid);
    expect((await call("payment_status")).data).toMatchObject({ status: "paid" });
    expect((await call("pay_person", ada)).data).toMatchObject({ status: "paid" });
    expect(spend).toHaveBeenCalledTimes(2);
  });

  it("passes on a refusal that came late, in the same words", async () => {
    let refuse!: (err: unknown) => void;
    spend.mockImplementation(() => new Promise((_, reject) => (refuse = reject)));
    const call = await connect(undefined, { answerWithinMs: 20 });
    await call("pay_person", ada);
    refuse(new sdk.MergenError("over_limit"));
    await vi.waitFor(async () => {
      const ended = await call("payment_status");
      expect(ended.data).toMatchObject({ status: "not_paid", reason: "over_limit" });
      expect(ended.text).toContain("was not paid, and no money moved.");
      expect(ended.text).toContain("more than the budget allows");
    });
  });

  it("does not say that no money moved when the fee is gone", async () => {
    let refuse!: (err: unknown) => void;
    spend.mockImplementation(() => new Promise((_, reject) => (refuse = reject)));
    const call = await connect(undefined, { answerWithinMs: 20 });
    await call("pay_person", ada);
    refuse(new sdk.MergenError("failed", null, HASH));
    await vi.waitFor(async () => {
      const ended = await call("payment_status");
      expect(ended.data).toMatchObject({ status: "not_paid", reason: "failed" });
      expect(ended.text).toMatch(/was not paid\. .*Nothing moved except the fee/);
      expect(ended.text).not.toContain("no money moved");
    });
  });
});

describe("payment_status", () => {
  it("does not take a server that is behind for a no", async () => {
    const call = await connect();
    spend.mockRejectedValue(new sdk.MergenError("timeout", null, HASH));
    await call("pay_person", { person: "Ada", amount: "1" });
    const gaveUpAt = Math.floor(Date.now() / 1000);

    status.mockResolvedValue({ status: "unknown", ledgerTime: gaveUpAt - 60 });
    const behind = await call("payment_status", { hash: HASH });
    expect(behind.data).toMatchObject({ status: "unknown", hash: HASH });
    expect(behind.text).toContain("cannot say yet");
    expect(behind.text).toContain("do not pay again");

    status.mockResolvedValue({ status: "unknown", ledgerTime: gaveUpAt + 60 });
    const over = await call("payment_status", { hash: HASH });
    expect(over.data).toMatchObject({ status: "not_paid", reason: "not_included" });
    expect(over.text).toContain("No money moved");

    status.mockResolvedValue({ status: "paid", ledgerTime: gaveUpAt + 60 });
    expect((await call("payment_status", { hash: HASH })).text).toContain("It went through.");
  });

  it("says what it does not know about a payment that it did not follow", async () => {
    const call = await connect();
    status.mockResolvedValue({ status: "unknown", ledgerTime: now + 600 });
    const { text, data } = await call("payment_status", { hash: "ef".repeat(32) });
    expect(data).toMatchObject({ status: "unknown" });
    expect(text).toContain("while a payment is still on its way");
    expect(text).toContain("do not pay again");
  });
});

describe("whoIs", () => {
  it("knows a person by name or by number, however it is written", () => {
    const { people } = file;
    for (const text of ["Ada", " ada ", "+447700900214", "+44 7700 900-214", "447700900214"]) {
      expect(whoIs(people, text)?.name).toBe("Ada");
    }
    for (const text of ["Ad", "900214", "", "Bob"]) expect(whoIs(people, text)).toBeNull();
  });
});
