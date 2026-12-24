import { xdr } from "@stellar/stellar-sdk";
import type { ContractOwner, IncomingPayment } from "@mergenpay/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  NOW,
  OWN,
  SMART,
  TEST,
  approvalOf,
  addressOf,
  config,
  found,
  foundInfo,
  hashOf,
  iso,
  keys,
  linkedState,
  linkedTo,
  lookedUp,
  refusal,
  run,
  setup,
  start,
  watch,
  type World,
} from "../test-kit";
import type { Create } from "../wallets/passkey";
import { clearGuestKeys, setGuestKeys } from "../wallets/key-vault";

// The wallet of a passkey that gives no secret: a contract account. It approves, and our test
// wallet sends; Horizon does not know it. Everything else is as for any other wallet.

beforeEach(() => setGuestKeys(keys));

const CREATION = "the call that creates it" as unknown as xdr.Operation;
const [XLM, USDC] = config.pay.assets;

/** A device whose passkeys give no secret: the wallet is made with the call it is given. */
const device = (over: World["passkeys"] = {}): World["passkeys"] => ({
  make: async (create: Create) => {
    await create(CREATION, SMART.address);
    return { ok: true, value: { address: SMART.address } };
  },
  ...over,
});
const opened = { type: "SETUP_WALLET", wallet: SMART } as const;

/** Somebody who has a smart wallet, with the number OWN. */
const holding = (world: World = {}) =>
  setup({ state: run(linkedState(SMART), opened), ...world, passkeys: device(world.passkeys) });

describe("making one and linking a number to it", () => {
  it("is created and paid for by our test wallet, with test money from the other one", async () => {
    const app = setup({ passkeys: device() });
    await start(app, "passkey");
    expect(app.state().mine).toMatchObject({
      kind: "linked",
      claim: { number: OWN, wallet: SMART, record: { owner: SMART.address } },
    });
    expect(app.sdk.sendAs).toHaveBeenCalledWith(config.directory, keys.payer, CREATION);
    expect(app.sdk.sendToContract).toHaveBeenCalledWith(config.directory, keys.owner, {
      to: SMART.address,
      asset: XLM,
      amount: "1000",
    });
    // It is asked nothing that only an ordinary account can answer.
    expect(app.sdk.checkPayerFunds).not.toHaveBeenCalled();
    expect(app.sdk.fundAccount).not.toHaveBeenCalled();
    expect(app.passkeys.sign).not.toHaveBeenCalled();
  });

  it("stops asking for the fingerprint while it is created, and asks again for the link", async () => {
    const app = setup({ passkeys: device() });
    const stages = watch(app.store, ({ mine }) => (mine.kind === "setup" ? mine.stage : mine.kind));
    await start(app, "passkey");
    expect(stages.slice(0, 2)).toEqual(["wallet", "making"]);
    expect(stages.slice(-3)).toEqual(["approve", "linking", "linked"]);
  });

  it("approves the link, and our test wallet pays the fee", async () => {
    const app = setup({ passkeys: device() });
    await start(app, "passkey");
    const { owner } = vi.mocked(app.sdk.claimDemoNumber).mock.lastCall![0];
    expect(owner).toMatchObject({ address: SMART.address, feePayer: keys.payer });
    expect(app.passkeys.signAuthEntry).toHaveBeenCalledTimes(1);
  });

  it("gets some of our test dollars afterwards, when there are any", async () => {
    clearGuestKeys();
    const rich = setup({ passkeys: device() });
    await start(rich, "passkey");
    await vi.waitFor(() => expect(rich.sdk.sendToContract).toHaveBeenCalledTimes(2));
    expect(rich.sdk.sendToContract).toHaveBeenLastCalledWith(config.directory, keys.payer, {
      to: SMART.address,
      asset: USDC,
      amount: "100",
    });
    expect(rich.sdk.prepareTestDollars).not.toHaveBeenCalled();

    const guest = { owner: keys.owner, payer: keys.payer, fundingHash: hashOf("0") };
    clearGuestKeys();
    const poor = setup({
      passkeys: device(),
      sdk: { createGuestKeys: async () => ({ ...guest, dollars: false }) },
    });
    await start(poor, "passkey");
    await vi.waitFor(() => expect(poor.sdk.readContractBalances).toHaveBeenCalled());
    expect(poor.sdk.sendToContract).toHaveBeenCalledTimes(1);
  });

  it("is there without test money too, and is not made when our test wallet is missing", async () => {
    const app = setup({
      passkeys: device(),
      sdk: { sendToContract: () => Promise.reject(refusal("unavailable")) },
    });
    await start(app, "passkey");
    expect(app.state().mine.kind).toBe("linked");

    clearGuestKeys();
    const alone = setup({
      passkeys: device({
        make: async (create: Create) =>
          create(CREATION, SMART.address).then(
            () => ({ ok: true as const, value: { address: SMART.address } }),
            () => ({ ok: false as const, reason: "failed" as const }),
          ),
      }),
      sdk: { createGuestKeys: () => Promise.reject(new Error("no test money")) },
    });
    await start(alone, "passkey");
    expect(alone.state().mine).toMatchObject({
      kind: "setup",
      error: { reason: "passkey_failed" },
    });
    expect(alone.sdk.sendAs).not.toHaveBeenCalled();
  });

  it("says that the person said no", async () => {
    const no = () => Promise.reject(Object.assign(new Error("no"), { reason: "cancelled" }));
    const app = setup({ passkeys: device({ signAuthEntry: no }) });
    await start(app, "passkey");
    expect(app.state().mine).toMatchObject({ kind: "setup", error: { reason: "cancelled" } });
  });
});

describe("moving and turning off", () => {
  it("approves a move away, and our test wallet is there to pay for it after a reload", async () => {
    clearGuestKeys();
    const app = holding();
    app.dispatch({ type: "MOVE_REQUESTED", to: null });
    await app.effects.move("test");
    expect(app.state().mine).toMatchObject({ kind: "linked", claim: { wallet: TEST } });
    const { from } = vi.mocked(app.sdk.moveNumber).mock.lastCall![0];
    expect(from).toMatchObject({ address: SMART.address, feePayer: keys.payer });
  });

  it("turns its number off", async () => {
    const app = holding();
    app.dispatch({ type: "UNLINK_REQUESTED" });
    await app.effects.unlink();
    expect(app.state().mine.kind).toBe("unlinked");
    const { owner } = vi.mocked(app.sdk.revokeDemoNumber).mock.lastCall![0];
    expect("feePayer" in owner).toBe(true);
  });
});

describe("paying from one", () => {
  /** Pay, at the moment the person said yes, from the smart wallet. */
  function paying(world: World = {}) {
    const state = run(
      lookedUp(run(linkedState(SMART), opened), foundInfo({ owner: addressOf("stranger") })),
      { type: "SOURCE_CHOSEN", source: "passkey" },
      { type: "REVIEW", now: NOW },
      { type: "SEND_CONFIRMED" },
    );
    const app = setup({ state, ...world, passkeys: device(world.passkeys) });
    return { app, send: () => app.effects.send() };
  }

  it("builds the payment for our test wallet to send, and has the smart wallet approve it", async () => {
    const { app, send } = paying();
    await send();
    expect(app.state().pay.tray.kind).toBe("receipt");
    expect(app.sdk.prepareCheckedPayment).toHaveBeenCalledWith(
      expect.objectContaining({ from: SMART.address, source: addressOf("payer") }),
    );
    const [, , owner] = vi.mocked(app.sdk.approveForContract).mock.lastCall!;
    expect(owner).toMatchObject({ address: SMART.address, feePayer: keys.payer });
    expect(app.passkeys.sign).not.toHaveBeenCalled();
  });

  it("says when there is too little in it, without asking for the fingerprint", async () => {
    const { app, send } = paying({
      sdk: { readContractBalances: async () => ({ XLM: "5000", USDC: "0.5" }) },
    });
    await send();
    expect(app.state().pay.tray).toMatchObject({ kind: "failed", reason: "not_enough" });
    expect(app.passkeys.signAuthEntry).not.toHaveBeenCalled();
  });

  it("sends nothing when the person says no, and says so", async () => {
    const no = () => Promise.reject(Object.assign(new Error("no"), { reason: "cancelled" }));
    const { app, send } = paying({ passkeys: { signAuthEntry: no } });
    await send();
    expect(app.state().pay.tray).toMatchObject({ kind: "failed", reason: "cancelled" });
    expect(app.sdk.submitSigned).not.toHaveBeenCalled();
  });

  it("sends nothing when the approval could not be checked", async () => {
    const { app, send } = paying({
      sdk: { approveForContract: () => Promise.reject(refusal("unavailable")) },
    });
    await send();
    expect(app.state().pay.tray).toMatchObject({ kind: "failed", unknown: false });
    expect(app.sdk.submitSigned).not.toHaveBeenCalled();
  });

  it("can repeat the payment, and stop it again", async () => {
    const { app, send } = paying();
    await send();
    app.dispatch({ type: "REPEAT_REQUESTED" });
    await app.effects.repeat();
    const { signer, from } = vi.mocked(app.sdk.createOrder).mock.lastCall![0];
    expect(from).toBe(SMART.address);
    expect((signer as ContractOwner).feePayer).toBe(keys.payer);
    const [order] = app.state().orders;
    await app.effects.stopOrder(order!.id, SMART);
    expect(app.state().orders).toEqual([]);
  });
});

describe("what it holds and receives", () => {
  it("is read from the contracts, because Horizon does not know it", async () => {
    const app = holding();
    await app.effects.readBalance();
    expect(app.state().balance).toEqual({ XLM: 5000, USDC: 100 });
    expect(app.sdk.readBalances).not.toHaveBeenCalled();
  });

  it("keeps the last balance when Stellar does not answer", async () => {
    const app = holding({
      sdk: { readContractBalances: () => Promise.reject(refusal("unavailable")) },
    });
    const before = app.state().balance;
    await app.effects.readBalance();
    expect(app.state().balance).toBe(before);
  });

  it("goes on reading payments from where it was", async () => {
    const payment: IncomingPayment = {
      id: "1",
      hash: hashOf("a"),
      from: addressOf("stranger"),
      amount: "5",
      asset: "USDC",
      at: iso(NOW),
      memo: "Lunch",
    };
    const readContractPayments = vi
      .fn()
      .mockResolvedValueOnce({ payments: [payment], cursor: "here" })
      .mockResolvedValue({ payments: [], cursor: "there" });
    const app = holding({ sdk: { readContractPayments } });
    const stop = app.effects.startWatcher(SMART.address);
    const since = app.state().mine.kind === "linked" ? linkedSince(app) : "";
    await app.effects.pollOnce(SMART.address, since);
    await app.effects.pollOnce(SMART.address, since);
    stop();
    expect(app.state().incoming.items).toMatchObject([{ amount: "5", note: "Lunch" }]);
    expect(app.sdk.readPaymentMemo).not.toHaveBeenCalled();
    expect(app.sdk.watchPayments).not.toHaveBeenCalled();
    expect(app.sdk.recentIncomingPayments).not.toHaveBeenCalled();
    expect(readContractPayments.mock.calls.map(([asked]) => asked.cursor)).toEqual([
      undefined,
      "here",
    ]);
    expect(readContractPayments).toHaveBeenCalledWith(
      expect.objectContaining({ mandateContractId: config.mandateContractId, since }),
    );

    // After "Start over" the list is empty, and the same wallet can be opened again.
    app.effects.startWatcher(SMART.address);
    await app.effects.pollOnce(SMART.address, since);
    expect(readContractPayments.mock.lastCall?.[0].cursor).toBeUndefined();
  });
});

const linkedSince = (app: ReturnType<typeof setup>) => {
  const { mine } = app.state();
  return mine.kind === "linked" ? mine.claim.record.claimedAt : "";
};

it("comes back on another device by the number the person types", async () => {
  const app = setup({
    passkeys: device({
      open: async () => ({ ok: true, value: { address: SMART.address, note: null } }),
    }),
    sdk: {
      resolvePhone: async (number) => found({ owner: SMART.address }, number),
      readDirectory: async () => linkedTo(SMART.address),
    },
  });
  app.dispatch({ type: "OPEN_REQUESTED", pick: true });
  await app.effects.open();
  app.dispatch({ type: "RECALL_REQUESTED" });
  await app.effects.recall(OWN);
  expect(app.state().mine).toMatchObject({ kind: "linked", claim: { wallet: SMART } });
});

// A real approval goes through the holder unchanged but for what the wallet adds to it.
it("hands an approval to the wallet as it came", async () => {
  const app = holding();
  app.dispatch({ type: "UNLINK_REQUESTED" });
  await app.effects.unlink();
  const [entry] = vi.mocked(app.passkeys.signAuthEntry).mock.lastCall!;
  expect(entry.toXdr("base64")).toBe(approvalOf(SMART.address));
});

describe("the test money for a new one", () => {
  const gift = { to: SMART.address, asset: XLM, amount: "1000" };

  it("is not sent when the creation fails: the address may be somebody else's by then", async () => {
    const app = setup({
      passkeys: device({
        make: async (create: Create) =>
          create(CREATION, SMART.address).then(
            () => ({ ok: true as const, value: { address: SMART.address } }),
            () => ({ ok: false as const, reason: "failed" as const }),
          ),
      }),
      sdk: { sendAs: () => Promise.reject(refusal("failed")) },
    });
    await start(app, "passkey");
    expect(app.state().mine).toMatchObject({ kind: "setup", error: { reason: "passkey_failed" } });
    expect(app.sdk.sendToContract).not.toHaveBeenCalled();
  });

  it("is sent after the creation, and not beside it", async () => {
    const app = setup({ passkeys: device() });
    await start(app, "passkey");
    const created = vi.mocked(app.sdk.sendAs).mock.invocationCallOrder[0]!;
    const given = vi.mocked(app.sdk.sendToContract).mock.invocationCallOrder[0]!;
    expect(created).toBeLessThan(given);
    expect(app.sdk.sendToContract).toHaveBeenNthCalledWith(1, config.directory, keys.owner, gift);
  });

  it("is sent as well when the wallet was there already, from a try whose answer was lost", async () => {
    const app = setup({
      // Nothing is created this time: the package found the wallet and opened it.
      passkeys: device({ make: async () => ({ ok: true, value: { address: SMART.address } }) }),
    });
    await start(app, "passkey");
    expect(app.state().mine.kind).toBe("linked");
    expect(app.sdk.sendAs).not.toHaveBeenCalled();
    expect(app.sdk.sendToContract).toHaveBeenNthCalledWith(1, config.directory, keys.owner, gift);
  });
});
