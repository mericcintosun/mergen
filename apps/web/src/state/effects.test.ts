import {
  Account,
  Asset,
  BASE_FEE,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  type Horizon,
  type Transaction,
} from "@stellar/stellar-sdk";
import {
  DirectoryError,
  PaymentError,
  buildPayment,
  type DirectoryErrorReason,
  type ResolveResult,
} from "@mergen/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Config } from "@/lib/config";
import {
  APPROVE_TIMEOUT_MS,
  CONNECT_TIMEOUT_MS,
  createEffects,
  isDefiniteFailure,
  type Sdk,
} from "./effects";
import { clearGuestKeys, getPayerKey, hasGuestKeys } from "./key-vault";
import { createInitialState } from "./machine";
import { payTerms } from "./money";
import { createMergenStore } from "./store";
import type { WalletKit } from "./wallets";

// Fictional number from the UK drama range.
const OWN = "+447700900214";
const DAY = 24 * 60 * 60 * 1000;

const config: Config = {
  attesterUrl: "/svc/attester",
  pepperUrl: "",
  bridgeUrl: "/svc/wallets",
  federationDomain: "sandbox.localhost",
  horizonUrl: "https://horizon-testnet.stellar.org",
  friendbotUrl: "https://friendbot.stellar.org",
  explorerUrl: "https://stellar.expert/explorer/testnet",
  // These tests run against the local stand-in store, not the directory contract.
  directory: null,
  pay: null,
  sourceUrl: "",
};

function record(owner: string, ownerSince = new Date(Date.now() - 30 * DAY).toISOString()) {
  return {
    identifier: "c".repeat(64),
    owner,
    source: "demo" as const,
    claimedAt: ownerSince,
    ownerSince,
    expiresAt: new Date(Date.now() + DAY).toISOString(),
    store: "stand-in" as const,
    identifierMode: "bls-test-key" as const,
  };
}

const owner = Keypair.random();
const payer = Keypair.random();

function setup(
  overrides: Partial<Sdk> = {},
  fetchImpl?: typeof fetch,
  wallets?: () => Promise<WalletKit>,
  settings: Partial<Config> = {},
) {
  const merged = { ...config, ...settings };
  const store = createMergenStore(createInitialState(payTerms(merged.pay)));
  const sdk: Partial<Sdk> = {
    createGuestKeys: vi.fn(async (opts) => {
      opts.onStep?.("keys");
      opts.onStep?.("funding");
      return { owner, payer, fundingHash: "f".repeat(64), dollars: opts.dollars !== undefined };
    }),
    claimDemoNumber: vi.fn(async () => ({
      ok: true as const,
      number: OWN,
      record: record(owner.publicKey()),
    })),
    watchPayments: vi.fn(() => () => {}),
    ...overrides,
  };
  const effects = createEffects({
    dispatch: store.dispatch,
    getState: store.getState,
    config: merged,
    sdk,
    fetch: fetchImpl,
    // The test-wallet flows must never load the code that talks to wallets.
    wallets: wallets ?? (() => Promise.reject(new Error("the wallet code was loaded"))),
  });
  return { store, effects, sdk };
}

describe("effects", () => {
  it("makes the guest keys once per tab and puts only public keys in state", async () => {
    const { store, effects, sdk } = setup();
    store.dispatch({ type: "TAKE_NUMBER" });
    await Promise.all([effects.claim(), effects.ensureGuestKeys(), effects.ensureGuestKeys()]);
    expect(sdk.createGuestKeys).toHaveBeenCalledTimes(1);
    expect(vi.mocked(sdk.createGuestKeys!).mock.calls[0]![0]).toMatchObject({
      fundProxyUrl: "/svc/attester/v1/dev/fund",
    });
    expect(hasGuestKeys()).toBe(true);
    const s = store.getState();
    expect(s.mine).toMatchObject({ kind: "claimed", claim: { number: OWN } });
    expect(s.guest).toMatchObject({
      phase: "ready",
      owner: owner.publicKey(),
      payer: payer.publicKey(),
    });
    expect(JSON.stringify(s)).not.toContain(owner.secret());
    expect(JSON.stringify(s)).not.toContain(payer.secret());

    // A second provider in the same tab reuses the keys.
    const again = setup();
    await again.effects.ensureGuestKeys();
    expect(again.sdk.createGuestKeys).not.toHaveBeenCalled();
  });

  it("looks up on the server path when the blind service URL is empty, and keeps the path", async () => {
    const resolvePhone = vi.fn(async (): Promise<ResolveResult> => ({
      status: "found",
      path: "server",
      e164: OWN,
      record: record(owner.publicKey()),
      destination: owner.publicKey(),
    }));
    const { store, effects } = setup({ resolvePhone });
    store.dispatch({ type: "ENTRY_PASTED", country: "GB", national: "7700900214" });
    const l = store.getState().pay.lookup;
    if (l.status !== "looking") throw new Error("expected looking");
    await effects.lookup(l.seq, l.e164);
    expect(resolvePhone).toHaveBeenCalledWith(OWN, {
      attesterUrl: "/svc/attester",
      pepperUrl: undefined,
    });
    expect(store.getState().pay.lookup).toMatchObject({
      status: "done",
      result: { status: "found", path: "server" },
    });
  });

  it("reports an unreachable lookup when the SDK throws", async () => {
    const { store, effects } = setup({
      resolvePhone: vi.fn(async () => Promise.reject(new Error("x"))),
    });
    const l = store.getState().pay.lookup;
    if (l.status !== "looking") throw new Error("expected looking");
    await effects.lookup(l.seq, l.e164);
    expect(store.getState().pay.lookup).toMatchObject({
      status: "done",
      result: { status: "unavailable" },
    });
  });

  async function toSending(overrides: Partial<Sdk>, note = "") {
    const ctx = setup({
      resolvePhone: vi.fn(async (): Promise<ResolveResult> => ({
        status: "found",
        path: "server",
        e164: OWN,
        record: record(owner.publicKey()),
        destination: owner.publicKey(),
      })),
      buildPayment: vi.fn(async () => ({ hash: () => new Uint8Array(32).fill(0xab) }) as never),
      keySigner: vi.fn(
        () =>
          <T>(tx: T) =>
            tx,
      ) as unknown as Sdk["keySigner"],
      ...overrides,
    });
    await ctx.effects.ensureGuestKeys();
    ctx.store.dispatch({ type: "ENTRY_PASTED", country: "GB", national: "7700900214" });
    const l = ctx.store.getState().pay.lookup;
    if (l.status !== "looking") throw new Error("expected looking");
    await ctx.effects.lookup(l.seq, l.e164);
    ctx.store.dispatch({ type: "NOTE_CHANGED", note });
    ctx.store.dispatch({ type: "REVIEW", now: Date.now() });
    ctx.store.dispatch({ type: "SEND_CONFIRMED" });
    return ctx;
  }

  it("sends 1 XLM from the guest payer and shows the receipt", async () => {
    const submitPayment = vi.fn(async () => ({ hash: "ab".repeat(32), ledger: 99 }));
    const { store, effects, sdk } = await toSending({ submitPayment });
    await effects.send();
    expect(sdk.buildPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        from: getPayerKey()!.publicKey(),
        to: owner.publicKey(),
        amountXlm: "1",
      }),
    );
    expect(vi.mocked(sdk.buildPayment!).mock.calls[0]![0]).not.toHaveProperty("memoText");
    expect(store.getState().pay.tray).toMatchObject({
      kind: "receipt",
      note: null,
      href: `https://stellar.expert/explorer/testnet/tx/${"ab".repeat(32)}`,
    });
  });

  it("sends the note as the payment's memo, trimmed", async () => {
    const submitPayment = vi.fn(async () => ({ hash: "ab".repeat(32), ledger: 99 }));
    const { store, effects, sdk } = await toSending({ submitPayment }, "  Lunch, thanks ");
    await effects.send();
    expect(sdk.buildPayment).toHaveBeenCalledWith(
      expect.objectContaining({ amountXlm: "1", memoText: "Lunch, thanks" }),
    );
    expect(store.getState().pay.tray).toMatchObject({ kind: "receipt", note: "Lunch, thanks" });
    expect(store.getState().pay.note).toBe("");
  });

  it("looks the number up again right before sending, and stops when it changed", async () => {
    const elsewhere = Keypair.random().publicKey();
    const linked = (to: string): ResolveResult => ({
      status: "found",
      path: "server",
      e164: OWN,
      record: record(to),
      destination: to,
    });
    for (const [again, outcome] of [
      [{ status: "none", path: "server" }, "none"],
      [{ status: "expired", path: "server", expiredAt: "2026-12-14T00:00:00.000Z" }, "expired"],
      [linked(elsewhere), "moved"],
      [{ status: "unavailable" }, "unavailable"],
    ] as Array<[ResolveResult, string]>) {
      const submitPayment = vi.fn();
      const buildPayment = vi.fn();
      // The first look-up is the one the person sees; the next one is made when they send.
      const resolvePhone = vi
        .fn(async () => again)
        .mockResolvedValueOnce(linked(owner.publicKey()));
      const { store, effects } = setup({ submitPayment, buildPayment, resolvePhone });
      store.dispatch({ type: "TAKE_NUMBER" });
      await effects.claim();
      store.dispatch({ type: "PAY_OWN" });
      const lookup = store.getState().pay.lookup;
      if (lookup.status !== "looking") throw new Error("no look-up started");
      await effects.lookup(lookup.seq, lookup.e164);
      store.dispatch({ type: "REVIEW", now: Date.now() });
      expect(store.getState().pay.tray.kind).toBe("confirm");

      store.dispatch({ type: "SEND_CONFIRMED" });
      await effects.send();
      expect(store.getState().pay.tray).toMatchObject({ kind: "outcome", outcome });
      expect(resolvePhone).toHaveBeenCalledTimes(2);
      // Nothing was built, so nothing could be sent.
      expect(buildPayment).not.toHaveBeenCalled();
      expect(submitPayment).not.toHaveBeenCalled();
      // The line under the number says the new answer too.
      expect(store.getState().pay.lookup).toMatchObject({
        status: "done",
        result: { status: again.status },
      });
    }
  });

  it("a refused payment keeps the tray open with the code, and is not resent", async () => {
    const submitPayment = vi.fn(async () =>
      Promise.reject(new PaymentError(["tx_failed", "op_underfunded"])),
    );
    const { store, effects } = await toSending({ submitPayment });
    await effects.send();
    await effects.send(); // a second call does nothing: the tray is no longer sending
    expect(submitPayment).toHaveBeenCalledTimes(1);
    expect(store.getState().pay.tray).toMatchObject({
      kind: "failed",
      code: "tx_failed, op_underfunded",
      unknown: false,
    });
  });

  it("a network failure after submit is unknown, with an explorer link to check", async () => {
    const submitPayment = vi.fn(async () => Promise.reject(new PaymentError(["network"])));
    const { store, effects } = await toSending({ submitPayment });
    await effects.send();
    expect(store.getState().pay.tray).toMatchObject({ kind: "failed", unknown: true });
    expect(store.getState().activity[0]).toMatchObject({
      kind: "unconfirmed",
      amount: 1,
      number: OWN,
      href: `https://stellar.expert/explorer/testnet/tx/${"ab".repeat(32)}`,
    });
  });

  it("revokes, then lists the readers that ran", async () => {
    const fetchImpl = vi.fn(
      async () => new Response(JSON.stringify({ detail: "not found" }), { status: 404 }),
    );
    const resolvePhone = vi.fn(async (): Promise<ResolveResult> => ({
      status: "none",
      path: "server",
    }));
    const revokeDemoNumber = vi.fn(async () => ({
      ok: true as const,
      revokedAt: new Date().toISOString(),
    }));
    const { store, effects } = setup(
      { resolvePhone, revokeDemoNumber },
      fetchImpl as unknown as typeof fetch,
    );
    store.dispatch({ type: "TAKE_NUMBER" });
    await effects.claim();
    store.dispatch({ type: "REVOKE_REQUESTED" });
    await effects.revoke();
    expect(revokeDemoNumber).toHaveBeenCalledWith(
      expect.objectContaining({ identifier: "c".repeat(64) }),
    );
    // The number travels in the body. The URL of the check never carries it.
    expect(fetchImpl).toHaveBeenCalledWith(
      "/svc/wallets/address",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ q: `${OWN}*sandbox.localhost`, type: "name" }),
        cache: "no-store",
      }),
    );
    for (const [url] of fetchImpl.mock.calls as unknown as [string][]) {
      expect(String(url)).not.toContain(OWN.slice(1));
    }
    expect(resolvePhone).toHaveBeenCalledWith(OWN, { attesterUrl: "/svc/attester" });
    const s = store.getState();
    expect(s.mine).toMatchObject({
      kind: "revoked",
      readers: [
        { id: "thisApp", status: "not-found" },
        { id: "walletLookup", status: "not-found" },
      ],
    });
    expect(s.trail.done[2]).toBe(true);
  });

  describe("when the connection drops after something was sent", () => {
    // With the directory contract configured, as after `pnpm dev`.
    const directory = { rpcUrl: "http://127.0.0.1:9", contractId: "C", attester: "G" };
    const IDENTIFIER = "d".repeat(64);
    const HASH = "e".repeat(64);
    const timeout = {
      ok: false as const,
      error: "timeout" as const,
      number: OWN,
      identifier: IDENTIFIER,
      hash: HASH,
    };
    const held = (recordOwner: string) => ({
      status: "found" as const,
      attester: "G",
      record: {
        owner: recordOwner,
        ownerSince: 1_799_990_000,
        verifiedAt: 1_799_990_000,
        expiresAt: 1_800_000_000,
        keyVersion: 0,
        discoverable: true,
        muxedId: null,
      },
    });

    it("a link is not called failed, and the next try finds it before asking for another", async () => {
      const claimDemoNumber = vi.fn(async () => timeout);
      const readDirectory = vi
        .fn()
        .mockResolvedValueOnce({ status: "unavailable" })
        .mockResolvedValue(held(owner.publicKey()));
      const { store, effects } = setup({ claimDemoNumber, readDirectory }, undefined, undefined, {
        directory,
      });
      const tryIt = async () => {
        store.dispatch({ type: "TAKE_NUMBER" });
        await effects.claim();
        return store.getState().mine;
      };
      const unconfirmed = { kind: "claiming", error: { step: "writing", reason: "unconfirmed" } };
      expect(await tryIt()).toMatchObject(unconfirmed);
      // Still offline: it says the same, and takes no second number.
      expect(await tryIt()).toMatchObject(unconfirmed);
      expect(claimDemoNumber).toHaveBeenCalledTimes(1);
      // Back online: the first number was linked after all.
      expect(await tryIt()).toMatchObject({
        kind: "claimed",
        claim: { number: OWN, record: { identifier: IDENTIFIER } },
      });
      expect(claimDemoNumber).toHaveBeenCalledTimes(1);
      expect(readDirectory).toHaveBeenCalledWith(IDENTIFIER, directory);
    });

    it("asks for a new number once the earlier one is known not to be linked", async () => {
      const claimDemoNumber = vi
        .fn()
        .mockResolvedValueOnce(timeout)
        .mockResolvedValue({ ok: true, number: OWN, record: record(owner.publicKey()) });
      const readDirectory = vi.fn(async () => ({ status: "none" as const }));
      const { store, effects } = setup({ claimDemoNumber, readDirectory }, undefined, undefined, {
        directory,
      });
      for (let i = 0; i < 2; i++) {
        store.dispatch({ type: "TAKE_NUMBER" });
        await effects.claim();
      }
      expect(store.getState().mine).toMatchObject({ kind: "claimed" });
      expect(claimDemoNumber).toHaveBeenCalledTimes(2);
    });

    it("an unlink is checked before anything is said about it", async () => {
      for (const [answer, expected] of [
        [{ status: "none" as const }, { kind: "revoked" }],
        [held(owner.publicKey()), { kind: "claimed", revokeError: "failed" }],
        [{ status: "unavailable" as const }, { kind: "claimed", revokeError: "unknown" }],
      ] as const) {
        const { store, effects } = setup(
          {
            revokeDemoNumber: vi.fn(async () => ({
              ok: false as const,
              error: "timeout" as const,
              hash: HASH,
            })),
            readDirectory: vi.fn(async () => answer),
            resolvePhone: vi.fn(async () => ({ status: "none" as const, path: "server" as const })),
          },
          async () => new Response("{}", { status: 404 }),
          undefined,
          { directory },
        );
        store.dispatch({ type: "TAKE_NUMBER" });
        await effects.claim();
        store.dispatch({ type: "REVOKE_REQUESTED" });
        await effects.revoke();
        expect(store.getState().mine).toMatchObject(expected);
      }
    });

    it("an unlink of something already gone counts as unlinked", async () => {
      const { store, effects } = setup(
        {
          revokeDemoNumber: vi.fn(async () => ({
            ok: false as const,
            error: "not_found" as const,
          })),
          resolvePhone: vi.fn(async () => ({ status: "none" as const, path: "server" as const })),
        },
        async () => new Response("{}", { status: 404 }),
      );
      store.dispatch({ type: "TAKE_NUMBER" });
      await effects.claim();
      store.dispatch({ type: "REVOKE_REQUESTED" });
      await effects.revoke();
      expect(store.getState().mine).toMatchObject({ kind: "revoked" });
    });
  });

  it("a failed revoke leaves the record unchanged", async () => {
    const revokeDemoNumber = vi.fn(async () => ({
      ok: false as const,
      error: "unavailable" as const,
    }));
    const { store, effects } = setup({ revokeDemoNumber });
    store.dispatch({ type: "TAKE_NUMBER" });
    await effects.claim();
    store.dispatch({ type: "REVOKE_REQUESTED" });
    await effects.revoke();
    expect(store.getState().mine).toMatchObject({ kind: "claimed", revokeError: "failed" });
  });

  describe("incoming payments", () => {
    const CLAIMED_AT = "2026-12-11T20:00:00.000Z";
    const incoming = (id: string, at = "2026-12-11T20:05:00Z") => ({
      id,
      hash: `hash-${id}`,
      from: payer.publicKey(),
      amount: "5.0000000",
      asset: "XLM" as const,
      at,
    });

    async function claimedWith(overrides: Partial<Sdk>) {
      const ctx = setup({
        claimDemoNumber: vi.fn(async () => ({
          ok: true as const,
          number: OWN,
          record: record(owner.publicKey(), CLAIMED_AT),
        })),
        ...overrides,
      });
      ctx.store.dispatch({ type: "TAKE_NUMBER" });
      await ctx.effects.claim();
      return ctx;
    }

    it("a poll reads the note of a new payment once and shows it", async () => {
      const recentIncomingPayments = vi.fn(async () => [incoming("1"), incoming("2")]);
      const readPaymentMemo = vi.fn(async (_h: unknown, hash: string) =>
        hash === "hash-1" ? "Lunch, thanks" : null,
      );
      const { store, effects } = await claimedWith({ recentIncomingPayments, readPaymentMemo });
      await effects.pollOnce(owner.publicKey(), CLAIMED_AT);
      expect(recentIncomingPayments).toHaveBeenCalledWith(
        expect.objectContaining({ account: owner.publicKey() }),
      );
      expect(store.getState().incoming.items).toMatchObject([
        { id: "2", note: null, href: "https://stellar.expert/explorer/testnet/tx/hash-2" },
        { id: "1", note: "Lunch, thanks", fromTestWallet: true },
      ]);
      expect(store.getState().incoming.watcher).toBe("polling");
      expect(store.getState().trail.done[1]).toBe(true);

      await effects.pollOnce(owner.publicKey(), CLAIMED_AT);
      expect(readPaymentMemo).toHaveBeenCalledTimes(2); // nothing new: no more requests
      expect(store.getState().incoming.items).toHaveLength(2);
    });

    it("a poll skips payments from before the number was linked", async () => {
      const readPaymentMemo = vi.fn(async () => "Old");
      const { store, effects } = await claimedWith({
        recentIncomingPayments: vi.fn(async () => [incoming("1", "2026-12-11T19:59:59Z")]),
        readPaymentMemo,
      });
      await effects.pollOnce(owner.publicKey(), CLAIMED_AT);
      expect(readPaymentMemo).not.toHaveBeenCalled();
      expect(store.getState().incoming.items).toEqual([]);
    });

    it("a note that cannot be read is asked for again, then the payment shows without it", async () => {
      const readPaymentMemo = vi.fn(async (): Promise<string | null> => {
        throw new Error("offline");
      });
      const { store, effects } = await claimedWith({
        recentIncomingPayments: vi.fn(async () => [incoming("1"), incoming("2")]),
        readPaymentMemo,
      });
      await effects.pollOnce(owner.publicKey(), CLAIMED_AT);
      await effects.pollOnce(owner.publicKey(), CLAIMED_AT);
      expect(store.getState().incoming.items).toEqual([]); // still asking, in order
      expect(readPaymentMemo).toHaveBeenCalledTimes(2);

      readPaymentMemo.mockImplementation(async () => "Lunch");
      await effects.pollOnce(owner.publicKey(), CLAIMED_AT);
      expect(store.getState().incoming.items.map((p) => [p.id, p.note])).toEqual([
        ["2", "Lunch"],
        ["1", "Lunch"],
      ]);

      const never = await claimedWith({
        recentIncomingPayments: vi.fn(async () => [incoming("9")]),
        readPaymentMemo: vi.fn(async (): Promise<string | null> => {
          throw new Error("offline");
        }),
      });
      for (let i = 0; i < 3; i++) await never.effects.pollOnce(owner.publicKey(), CLAIMED_AT);
      expect(never.store.getState().incoming.items).toMatchObject([{ id: "9", note: null }]);
    });

    it("a poll that cannot reach the network says so and adds nothing", async () => {
      const { store, effects } = await claimedWith({
        recentIncomingPayments: vi.fn(async () => Promise.reject(new Error("offline"))),
      });
      await effects.pollOnce(owner.publicKey(), CLAIMED_AT);
      expect(store.getState().incoming).toMatchObject({ items: [], watcher: "offline" });
    });

    it("a payment is dropped when the number was restarted while its note was read", async () => {
      let release: (memo: string | null) => void = () => {};
      const readPaymentMemo = vi.fn(
        () => new Promise<string | null>((resolve) => (release = resolve)),
      );
      const { store, effects } = await claimedWith({
        recentIncomingPayments: vi.fn(async () => [incoming("1")]),
        readPaymentMemo,
        revokeDemoNumber: vi.fn(async () => ({ ok: true as const, revokedAt: CLAIMED_AT })),
        resolvePhone: vi.fn(async (): Promise<ResolveResult> => ({
          status: "none",
          path: "server",
        })),
      });
      const polling = effects.pollOnce(owner.publicKey(), CLAIMED_AT);
      await vi.waitFor(() => expect(readPaymentMemo).toHaveBeenCalled());
      // A second poll while the first is still running does nothing.
      await effects.pollOnce(owner.publicKey(), CLAIMED_AT);
      expect(readPaymentMemo).toHaveBeenCalledTimes(1);
      store.dispatch({ type: "REVOKE_REQUESTED" });
      store.dispatch({ type: "REVOKE_SUCCEEDED", revokedAt: CLAIMED_AT, at: Date.now() });
      store.dispatch({ type: "TRAIL_RESTARTED" });
      release("Late");
      await polling;
      expect(store.getState().mine.kind).toBe("take");
      expect(store.getState().incoming.items).toEqual([]);
    });

    it("the live watcher hands the note over with the payment", async () => {
      let onPayment: Parameters<Sdk["watchPayments"]>[0]["onPayment"] = () => {};
      const stopWatching = vi.fn();
      const watchPayments = vi.fn((opts: Parameters<Sdk["watchPayments"]>[0]) => {
        onPayment = opts.onPayment;
        return stopWatching;
      });
      const { store, effects } = await claimedWith({ watchPayments });
      const stop = effects.startWatcher(owner.publicKey());
      expect(watchPayments).toHaveBeenCalledWith(
        expect.objectContaining({ account: owner.publicKey() }),
      );
      onPayment({ ...incoming("1"), memo: "Lunch, thanks" });
      expect(store.getState().incoming).toMatchObject({
        watcher: "live",
        items: [{ id: "1", note: "Lunch, thanks" }],
      });
      stop();
      onPayment({ ...incoming("2"), memo: null });
      expect(stopWatching).toHaveBeenCalled();
      expect(store.getState().incoming.items).toHaveLength(1);
    });
  });

  it("classifies payment failures", () => {
    expect(isDefiniteFailure(["tx_failed", "op_no_destination"])).toBe(true);
    expect(isDefiniteFailure(["http_400"])).toBe(true);
    expect(isDefiniteFailure(["network"])).toBe(false);
    expect(isDefiniteFailure(["http_504"])).toBe(false);
    expect(isDefiniteFailure([])).toBe(false);
  });
});

const VARIAL = { id: "varial", name: "Varial" };
/** Any network that is not the test network. */
const ELSEWHERE = "Some other network ; 2026";
const stranger = Keypair.random();

/** A Horizon that knows every account, at sequence 100. Nothing here reaches the network. */
const horizon = {
  loadAccount: async (id: string) => new Account(id, "100"),
} as unknown as Horizon.Server;

/** What an honest wallet does: sign its own copy of what it was sent. */
function signed(xdr: string, key: Keypair, passphrase: string = Networks.TESTNET): string {
  const copy = TransactionBuilder.fromXdr(xdr, passphrase);
  copy.sign(key);
  return copy.toXdr();
}

/** A wallet that is found, gives access, is on the test network and approves. */
function fakeWallet(over: Partial<WalletKit> = {}) {
  const key = Keypair.random();
  const kit: WalletKit = {
    findWallets: vi.fn(async () => [VARIAL]),
    connect: vi.fn(async () => ({ address: key.publicKey() })),
    network: vi.fn(async () => Networks.TESTNET as string | null),
    sign: vi.fn(async (_id: string, xdr: string) => signed(xdr, key)),
    ...over,
  };
  return { key, kit };
}

describe("paying from your own wallet", () => {
  afterEach(() => vi.useRealTimers());

  /**
   * The person's wallet is connected and the payment to OWN is being sent from it.
   * The payment is built and checked by the real SDK code; only the network is faked.
   */
  async function toApproval(walletOver: Partial<WalletKit> = {}, sdkOver: Partial<Sdk> = {}) {
    const wallet = fakeWallet(walletOver);
    const submitted: Transaction[] = [];
    const ctx = setup(
      {
        resolvePhone: vi.fn(async (): Promise<ResolveResult> => ({
          status: "found",
          path: "server",
          e164: OWN,
          record: record(owner.publicKey()),
          destination: owner.publicKey(),
        })),
        buildPayment: vi.fn((opts: Parameters<Sdk["buildPayment"]>[0]) =>
          buildPayment({ ...opts, horizon }),
        ),
        checkPayerFunds: vi.fn(async () => "ok" as const),
        submitPayment: vi.fn(async (_server: Horizon.Server, tx: Transaction) => {
          submitted.push(tx);
          return { hash: "cd".repeat(32), ledger: 7 };
        }),
        ...sdkOver,
      },
      undefined,
      async () => wallet.kit,
    );
    await ctx.effects.findWallets();
    await ctx.effects.connectWallet(VARIAL, "pay");
    ctx.store.dispatch({ type: "ENTRY_PASTED", country: "GB", national: "7700900214" });
    const l = ctx.store.getState().pay.lookup;
    if (l.status !== "looking") throw new Error("expected looking");
    await ctx.effects.lookup(l.seq, l.e164);
    ctx.store.dispatch({ type: "NOTE_CHANGED", note: "Lunch" });
    ctx.store.dispatch({ type: "REVIEW", now: Date.now() });
    ctx.store.dispatch({ type: "SEND_CONFIRMED" });
    return { ...ctx, wallet, submitted };
  }

  /** The payment did not go out: the tray says why, and nothing was submitted or listed. */
  function expectNotSent(ctx: Awaited<ReturnType<typeof toApproval>>, reason: string) {
    expect(ctx.store.getState().pay.tray).toMatchObject({
      kind: "failed",
      reason,
      unknown: false,
      href: null,
    });
    expect(ctx.sdk.submitPayment).not.toHaveBeenCalled();
    expect(ctx.submitted).toEqual([]);
    expect(ctx.store.getState().activity).toEqual([]);
  }

  it("finds the wallets in this browser and connects the one the person picks", async () => {
    const wallet = fakeWallet();
    const { store, effects } = setup({}, undefined, async () => wallet.kit);
    await effects.findWallets();
    expect(store.getState().wallets.search).toEqual({ status: "done", wallets: [VARIAL] });
    expect(wallet.kit.connect).not.toHaveBeenCalled(); // looking asks no wallet for anything
    await effects.connectWallet(VARIAL, "pay");
    expect(wallet.kit.connect).toHaveBeenCalledWith("varial");
    expect(store.getState().wallets).toMatchObject({
      source: "own",
      connected: { id: "varial", name: "Varial", address: wallet.key.publicKey() },
      ask: { status: "idle" },
    });
    expect(JSON.stringify(store.getState())).not.toContain(wallet.key.secret());
  });

  it("says so when there is no wallet, or when the wallet code cannot be loaded", async () => {
    const none = setup({}, undefined, async () => fakeWallet({ findWallets: async () => [] }).kit);
    await none.effects.findWallets();
    expect(none.store.getState().wallets.search).toEqual({ status: "done", wallets: [] });

    const broken = setup({}, undefined, () => Promise.reject(new Error("offline")));
    await broken.effects.findWallets();
    expect(broken.store.getState().wallets.search).toEqual({ status: "failed" });
    await broken.effects.connectWallet(VARIAL, "pay");
    expect(broken.store.getState().wallets).toMatchObject({
      source: "test",
      connected: null,
      ask: { status: "failed", reason: "failed" },
    });
  });

  it("a wallet that says no, gives nothing usable or never answers is not connected", async () => {
    const said = (connect: WalletKit["connect"]) =>
      setup({}, undefined, async () => fakeWallet({ connect }).kit);

    const no = said(async () => Promise.reject({ code: -4, message: "The user rejected this." }));
    await no.effects.connectWallet(VARIAL, "pay");
    expect(no.store.getState().wallets).toMatchObject({
      connected: null,
      ask: { status: "failed", wallet: VARIAL, reason: "cancelled" },
    });

    const junk = said(async () => ({ address: "not an address" }));
    await junk.effects.connectWallet(VARIAL, "pay");
    expect(junk.store.getState().wallets).toMatchObject({
      connected: null,
      ask: { status: "failed", reason: "failed" },
    });

    vi.useFakeTimers();
    const silent = said(() => new Promise(() => {}));
    const asked = silent.effects.connectWallet(VARIAL, "pay");
    await vi.advanceTimersByTimeAsync(CONNECT_TIMEOUT_MS - 1);
    expect(silent.store.getState().wallets.ask).toMatchObject({ status: "asking" });
    await vi.advanceTimersByTimeAsync(1);
    await asked;
    expect(silent.store.getState().wallets).toMatchObject({
      connected: null,
      ask: { status: "failed", reason: "no_answer" },
    });
  });

  it("drops a wallet's answer once the person has left", async () => {
    let allow!: (answer: { address: string }) => void;
    const wallet = fakeWallet({
      connect: () => new Promise<{ address: string }>((resolve) => (allow = resolve)),
    });
    const { store, effects } = setup({}, undefined, async () => wallet.kit);
    const asked = effects.connectWallet(VARIAL, "pay");
    await vi.waitFor(() => expect(allow).toBeTypeOf("function"));
    effects.leaveWalletAsk();
    allow({ address: wallet.key.publicKey() });
    await asked;
    expect(store.getState().wallets).toMatchObject({
      source: "test",
      connected: null,
      ask: { status: "idle" },
    });
  });

  it("builds the payment here, has the wallet approve it, and submits that same payment", async () => {
    const ctx = await toApproval();
    const { store, effects, sdk, wallet, submitted } = ctx;
    expect(store.getState().pay.tray).toMatchObject({ kind: "sending", stage: "approve" });
    await effects.send();

    // Our test wallet is not involved at all.
    expect(sdk.createGuestKeys).not.toHaveBeenCalled();
    expect(sdk.checkPayerFunds).toHaveBeenCalledWith(
      expect.objectContaining({ account: wallet.key.publicKey(), amount: "1" }),
    );
    expect(sdk.buildPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        from: wallet.key.publicKey(),
        to: owner.publicKey(),
        amountXlm: "1",
        memoText: "Lunch",
      }),
    );
    // The wallet was asked once, for the account that gave access.
    expect(wallet.kit.sign).toHaveBeenCalledTimes(1);
    const [id, xdr, address] = vi.mocked(wallet.kit.sign).mock.calls[0]!;
    expect([id, address]).toEqual(["varial", wallet.key.publicKey()]);

    // What was submitted is the payment built here, for the test network, with the
    // wallet's signature on it and nothing else.
    expect(submitted).toHaveLength(1);
    const tx = submitted[0]!;
    expect(tx.networkPassphrase).toBe(Networks.TESTNET);
    expect(tx.toXdr()).toBe(signed(xdr, wallet.key));
    expect(tx.source).toBe(wallet.key.publicKey());
    expect(tx.operations).toMatchObject([
      { type: "payment", destination: owner.publicKey(), amount: "1.0000000" },
    ]);
    expect(tx.signatures).toHaveLength(1);
    expect(wallet.key.verify(tx.hash(), tx.signatures[0]!.signature)).toBe(true);

    expect(store.getState().pay.tray).toMatchObject({
      kind: "receipt",
      note: "Lunch",
      wallet: { name: "Varial" },
      href: `https://stellar.expert/explorer/testnet/tx/${"cd".repeat(32)}`,
    });
    expect(store.getState().activity).toMatchObject([{ kind: "sent", amount: 1, number: OWN }]);
  });

  it("the person cancels in the wallet: nothing is sent", async () => {
    const ctx = await toApproval({
      sign: vi.fn(async () =>
        Promise.reject({ code: -4, message: "The user rejected this request." }),
      ),
    });
    await ctx.effects.send();
    expectNotSent(ctx, "cancelled");
    // Trying again asks the wallet again, and only then.
    expect(ctx.wallet.kit.sign).toHaveBeenCalledTimes(1);
  });

  it("a wallet on another network is not even asked to approve", async () => {
    const ctx = await toApproval({ network: vi.fn(async () => ELSEWHERE) });
    await ctx.effects.send();
    expectNotSent(ctx, "wrong_network");
    expect(ctx.wallet.kit.sign).not.toHaveBeenCalled();
    expect(ctx.sdk.buildPayment).not.toHaveBeenCalled();
  });

  it("a signature made for another network is refused, even when the wallet cannot say where it is", async () => {
    const key = Keypair.random();
    const ctx = await toApproval({
      connect: vi.fn(async () => ({ address: key.publicKey() })),
      network: vi.fn(async () => null),
      sign: vi.fn(async (_id: string, xdr: string) => signed(xdr, key, ELSEWHERE)),
    });
    await ctx.effects.send();
    expectNotSent(ctx, "wrong_network");
  });

  it("an answer from another account than the one that gave access is refused", async () => {
    const ctx = await toApproval({
      sign: vi.fn(async (_id: string, xdr: string) => signed(xdr, stranger)),
    });
    await ctx.effects.send();
    expectNotSent(ctx, "other_account");
  });

  it("a wallet with no test money, or not enough, is told so before it is asked", async () => {
    const none = await toApproval(
      {},
      { checkPayerFunds: vi.fn(async () => "no_account" as const) },
    );
    await none.effects.send();
    expectNotSent(none, "no_funds");
    expect(none.wallet.kit.sign).not.toHaveBeenCalled();

    const short = await toApproval(
      {},
      { checkPayerFunds: vi.fn(async () => "not_enough" as const) },
    );
    await short.effects.send();
    expectNotSent(short, "not_enough");
    expect(short.wallet.kit.sign).not.toHaveBeenCalled();
  });

  it("a payment the wallet changed is never submitted", async () => {
    /** A payment of `amount` XLM from the wallet to `destination`, signed by the wallet. */
    const forged = (key: Keypair, destination: string, amount: string) => {
      const tx = new TransactionBuilder(new Account(key.publicKey(), "100"), {
        fee: BASE_FEE,
        networkPassphrase: Networks.TESTNET,
      })
        .addOperation(Operation.payment({ destination, asset: Asset.native(), amount }))
        .setTimeout(180)
        .build();
      tx.sign(key);
      return tx.toXdr();
    };
    const changing = (answer: (key: Keypair) => string) => {
      const key = Keypair.random();
      return toApproval({
        connect: vi.fn(async () => ({ address: key.publicKey() })),
        sign: vi.fn(async () => answer(key)),
      });
    };

    // Same wallet, same amount, properly signed, but the money would go somewhere else.
    const elsewhere = await changing((key) => forged(key, stranger.publicKey(), "1"));
    await elsewhere.effects.send();
    expectNotSent(elsewhere, "changed");

    // A bigger amount to the right person is refused the same way.
    const more = await changing((key) => forged(key, owner.publicKey(), "100"));
    await more.effects.send();
    expectNotSent(more, "changed");

    // So is something that is not a payment at all, or an answer with no signature.
    const junk = await toApproval({ sign: vi.fn(async () => "not a transaction") });
    await junk.effects.send();
    expectNotSent(junk, "changed");
    const bare = await toApproval({ sign: vi.fn(async (_id: string, xdr: string) => xdr) });
    await bare.effects.send();
    expectNotSent(bare, "wallet_failed");
  });

  it("a wallet that never answers stops the payment after the wait", async () => {
    const ctx = await toApproval({ sign: vi.fn(() => new Promise<string>(() => {})) });
    vi.useFakeTimers();
    const sending = ctx.effects.send();
    await vi.advanceTimersByTimeAsync(APPROVE_TIMEOUT_MS - 1);
    expect(ctx.store.getState().pay.tray).toMatchObject({ kind: "sending", stage: "approve" });
    await vi.advanceTimersByTimeAsync(1);
    await sending;
    expectNotSent(ctx, "no_answer");
  });

  it("a wallet that breaks says so, and one that is gone counts as no answer", async () => {
    const broke = await toApproval({
      sign: vi.fn(async () => Promise.reject({ code: -1, message: "internal error" })),
    });
    await broke.effects.send();
    expectNotSent(broke, "wallet_failed");

    const gone = await toApproval({
      sign: vi.fn(async () => Promise.reject({ code: -1, message: "Varial is not connected" })),
    });
    await gone.effects.send();
    expectNotSent(gone, "no_answer");
  });

  it("after the person stops waiting, a late approval is never submitted", async () => {
    let approve!: (xdr: string) => void;
    let asked = "";
    const ctx = await toApproval({
      sign: vi.fn(
        (_id: string, xdr: string) =>
          new Promise<string>((resolve) => {
            asked = xdr;
            approve = resolve;
          }),
      ),
    });
    const first = ctx.effects.send();
    await vi.waitFor(() => expect(asked).not.toBe(""));
    ctx.effects.stopWaiting();
    expectNotSent(ctx, "stopped");

    // The wallet approves after all: a valid signature, and still nothing goes out.
    approve(signed(asked, ctx.wallet.key));
    await first;
    expectNotSent(ctx, "stopped");

    // Trying again is a new payment that the wallet is asked about again.
    ctx.store.dispatch({ type: "SEND_RETRY" });
    const second = ctx.effects.send();
    await vi.waitFor(() => expect(ctx.wallet.kit.sign).toHaveBeenCalledTimes(2));
    approve(signed(asked, ctx.wallet.key));
    await second;
    expect(ctx.submitted).toHaveLength(1);
    expect(ctx.store.getState().pay.tray).toMatchObject({ kind: "receipt" });
  });

  it("stopping does nothing once the approval is on its way to the network", async () => {
    let land!: (result: { hash: string; ledger: number }) => void;
    const ctx = await toApproval(
      {},
      {
        submitPayment: vi.fn(
          () => new Promise<{ hash: string; ledger: number }>((resolve) => (land = resolve)),
        ),
      },
    );
    const sending = ctx.effects.send();
    await vi.waitFor(() => expect(land).toBeTypeOf("function"));
    expect(ctx.store.getState().pay.tray).toMatchObject({ kind: "sending", stage: "signing" });
    ctx.effects.stopWaiting();
    expect(ctx.store.getState().pay.tray).toMatchObject({ kind: "sending", stage: "signing" });
    land({ hash: "ef".repeat(32), ledger: 9 });
    await sending;
    expect(ctx.store.getState().pay.tray).toMatchObject({ kind: "receipt", hash: "ef".repeat(32) });
  });

  it("a double tap asks the wallet once", async () => {
    const ctx = await toApproval();
    await Promise.all([ctx.effects.send(), ctx.effects.send()]);
    expect(ctx.wallet.kit.sign).toHaveBeenCalledTimes(1);
    expect(ctx.submitted).toHaveLength(1);
  });

  it("keeps “not sure it went through” for an answer that never came back", async () => {
    const ctx = await toApproval(
      {},
      { submitPayment: vi.fn(async () => Promise.reject(new PaymentError(["network"]))) },
    );
    await ctx.effects.send();
    const tray = ctx.store.getState().pay.tray;
    if (tray.kind !== "failed") throw new Error("expected failed");
    expect(tray).toMatchObject({ unknown: true, wallet: { id: "varial" } });
    // The link goes to the payment itself, never to the person's wallet.
    expect(tray.href).toMatch(/^https:\/\/stellar\.expert\/explorer\/testnet\/tx\/[0-9a-f]{64}$/);
    expect(tray.href).not.toContain(ctx.wallet.key.publicKey());
    expect(ctx.store.getState().activity).toMatchObject([{ kind: "unconfirmed", href: tray.href }]);
  });

  it("the network saying the wallet is short is told as not enough test money", async () => {
    const ctx = await toApproval(
      {},
      {
        submitPayment: vi.fn(async () =>
          Promise.reject(new PaymentError(["tx_failed", "op_underfunded"])),
        ),
      },
    );
    await ctx.effects.send();
    expect(ctx.store.getState().pay.tray).toMatchObject({
      kind: "failed",
      reason: "not_enough",
      unknown: false,
    });
    expect(ctx.store.getState().activity).toEqual([]);
  });

  it("a network that cannot be reached before the wallet is asked sends nothing", async () => {
    const ctx = await toApproval(
      {},
      { checkPayerFunds: vi.fn(async () => Promise.reject(new Error("offline"))) },
    );
    await ctx.effects.send();
    expectNotSent(ctx, "refused");
    expect(ctx.wallet.kit.sign).not.toHaveBeenCalled();
  });

  it("after the wallet could not pay, the same payment goes from our test wallet instead", async () => {
    const submitPayment = vi.fn(async () => ({ hash: "ab".repeat(32), ledger: 99 }));
    const ctx = await toApproval(
      {},
      {
        checkPayerFunds: vi.fn(async () => "no_account" as const),
        buildPayment: vi.fn(async () => ({ hash: () => new Uint8Array(32).fill(0xab) }) as never),
        keySigner: vi.fn(
          () =>
            <T>(tx: T) =>
              tx,
        ) as unknown as Sdk["keySigner"],
        submitPayment,
      },
    );
    await ctx.effects.send();
    expect(ctx.store.getState().pay.tray).toMatchObject({ kind: "failed", reason: "no_funds" });
    ctx.store.dispatch({ type: "SEND_FROM_TEST", now: Date.now() });
    expect(ctx.store.getState().pay.tray).toMatchObject({ kind: "confirm", wallet: null });
    expect(submitPayment).not.toHaveBeenCalled(); // nothing goes out without a new hold
    ctx.store.dispatch({ type: "SEND_CONFIRMED" });
    await ctx.effects.send();
    expect(ctx.sdk.buildPayment).toHaveBeenCalledWith(
      expect.objectContaining({ from: getPayerKey()!.publicKey(), memoText: "Lunch" }),
    );
    expect(ctx.wallet.kit.sign).not.toHaveBeenCalled();
    expect(ctx.store.getState().pay.tray).toMatchObject({ kind: "receipt", wallet: null });
  });
});

describe("linking a number to your own wallet", () => {
  afterEach(() => vi.useRealTimers());

  type ClaimOpts = Parameters<Sdk["claimDemoNumber"]>[0];
  type RevokeOpts = Parameters<Sdk["revokeDemoNumber"]>[0];

  /** Some transaction of the wallet's account: what is inside does not matter here. */
  const someTransaction = (address: string) =>
    buildPayment({
      horizon,
      from: address,
      to: owner.publicKey(),
      amountXlm: "1",
    });

  /**
   * An SDK whose link and unlink ask the owner to sign one transaction, as the real ones do.
   * `signedBy` collects whose signature each accepted transaction carries.
   */
  function askingSdk(signedBy: string[]): Partial<Sdk> {
    const ask = async (who: ClaimOpts["owner"]): Promise<boolean> => {
      if (who instanceof Keypair) throw new Error("a key of ours was used");
      try {
        const tx = await who.signTransaction(await someTransaction(who.address));
        if (Keypair.fromPublicKey(who.address).verify(tx.hash(), tx.signatures[0]!.signature))
          signedBy.push(who.address);
        return true;
      } catch {
        return false;
      }
    };
    return {
      checkPayerFunds: vi.fn(async () => "ok" as const),
      claimDemoNumber: vi.fn(async (opts: ClaimOpts) =>
        (await ask(opts.owner))
          ? {
              ok: true as const,
              number: OWN,
              record: record((opts.owner as { address: string }).address),
              hash: "ab".repeat(32),
            }
          : { ok: false as const, error: "declined" as const },
      ),
      revokeDemoNumber: vi.fn(async (opts: RevokeOpts) =>
        (await ask(opts.owner))
          ? { ok: true as const, revokedAt: "2026-12-14T20:00:00.000Z", hash: "cd".repeat(32) }
          : { ok: false as const, error: "declined" as const },
      ),
      resolvePhone: vi.fn(async () => ({ status: "none" as const, path: "server" as const })),
    };
  }

  async function connected(walletOver: Partial<WalletKit> = {}, sdkOver: Partial<Sdk> = {}) {
    const wallet = fakeWallet(walletOver);
    const signedBy: string[] = [];
    const ctx = setup(
      { ...askingSdk(signedBy), ...sdkOver },
      async () => new Response("{}", { status: 404 }),
      async () => wallet.kit,
    );
    await ctx.effects.findWallets();
    const mine = await ctx.effects.connectWallet(VARIAL, "link");
    if (!mine) throw new Error("expected a wallet");
    ctx.store.dispatch({ type: "TAKE_NUMBER", wallet: mine });
    return { ...ctx, wallet, signedBy, address: wallet.key.publicKey() };
  }

  it("links the number to that wallet, with its approval and no key of ours", async () => {
    const { store, effects, sdk, wallet, signedBy, address } = await connected();
    const payments = store.getState().wallets.source;
    await effects.claim();
    expect(store.getState().mine).toMatchObject({
      kind: "claimed",
      claim: { number: OWN, record: { owner: address }, wallet: { id: "varial", address } },
    });
    expect(signedBy).toEqual([address]);
    expect(wallet.kit.sign).toHaveBeenCalledTimes(1);
    expect(sdk.createGuestKeys).not.toHaveBeenCalled();
    // Linking a wallet does not make it the one that pays.
    expect(payments).toBe("test");
    expect(store.getState().wallets).toMatchObject({ source: "test", connected: { address } });
    expect(store.getState().activity).toMatchObject([{ kind: "linked", number: OWN }]);

    // Money that arrives there is listed, although no demo wallet exists.
    store.dispatch({
      type: "PAYMENT_ARRIVED",
      payment: {
        id: "1",
        hash: "h",
        from: "G",
        amount: "2.0000000",
        currency: "XLM",
        at: "x",
        memo: null,
      },
      via: "stream",
      href: "https://x/tx/h",
      at: Date.now(),
    });
    expect(store.getState().incoming.items).toHaveLength(1);

    // The same wallet unlinks it.
    store.dispatch({ type: "REVOKE_REQUESTED" });
    await effects.revoke();
    expect(store.getState().mine).toMatchObject({ kind: "revoked" });
    expect(signedBy).toEqual([address, address]);
  });

  it("says why the wallet did not approve, and leaves everything as it was", async () => {
    const cases: Array<[WalletKit["sign"], string]> = [
      [async () => Promise.reject({ code: -4, message: "no" }), "cancelled"],
      [async () => Promise.reject(new Error("wallet is not available")), "no_answer"],
      [async () => "nonsense", "changed"],
      [async (_id, xdr) => signed(xdr, stranger), "other_account"],
    ];
    for (const [sign, reason] of cases) {
      const { store, effects } = await connected({ sign });
      await effects.claim();
      expect(store.getState().mine).toMatchObject({
        kind: "claiming",
        error: { step: "writing", reason },
      });
      expect(store.getState().activity).toEqual([]);
      // Back to the first screen, where a demo number can be had instead.
      store.dispatch({ type: "CLAIM_LEFT" });
      expect(store.getState().mine).toEqual({ kind: "take" });
    }
  });

  it("asks nothing of a wallet that is on another network or cannot pay", async () => {
    const away = await connected({ network: async () => ELSEWHERE });
    await away.effects.claim();
    expect(away.store.getState().mine).toMatchObject({ error: { reason: "wrong_network" } });
    const poor = await connected({}, { checkPayerFunds: async () => "not_enough" });
    await poor.effects.claim();
    expect(poor.store.getState().mine).toMatchObject({ error: { reason: "low_funds" } });
    for (const { wallet, sdk } of [away, poor]) {
      expect(wallet.kit.sign).not.toHaveBeenCalled();
      expect(sdk.claimDemoNumber).not.toHaveBeenCalled();
    }
  });

  it("gives free test money to a wallet that is new to the test network", async () => {
    for (const funded of [true, false]) {
      const stages: string[] = [];
      const fundAccount = vi.fn(async () => {
        const { mine } = ctx.store.getState();
        if (mine.kind === "claiming") stages.push(mine.stage);
        return funded;
      });
      const ctx = await connected({}, { checkPayerFunds: async () => "no_account", fundAccount });
      await ctx.effects.claim();
      expect(stages).toEqual(["money"]);
      expect(fundAccount).toHaveBeenCalledWith(expect.objectContaining({ address: ctx.address }));
      expect(ctx.store.getState().mine).toMatchObject(
        funded ? { kind: "claimed" } : { kind: "claiming", error: { reason: "no_money" } },
      );
    }
  });

  it("drops a late approval once the person has stopped waiting", async () => {
    let approve!: () => void;
    const ctx = await connected({
      sign: (_id, xdr) =>
        new Promise((resolve) => (approve = () => resolve(signed(xdr, ctx.wallet.key)))),
    });
    const { store, effects, signedBy } = ctx;
    const linking = effects.claim();
    await vi.waitFor(() => expect(store.getState().mine).toMatchObject({ stage: "approve" }));
    effects.stopOwner();
    expect(store.getState().mine).toMatchObject({ error: { reason: "stopped" } });
    approve();
    await linking;
    expect(signedBy).toEqual([]); // what the wallet sent back was never handed on
    expect(store.getState().mine).toMatchObject({ kind: "claiming", error: { reason: "stopped" } });

    // Another try starts clean.
    store.dispatch({ type: "CLAIM_RETRY" });
    const again = effects.claim();
    await vi.waitFor(() => expect(store.getState().mine).toMatchObject({ stage: "approve" }));
    approve();
    await again;
    expect(store.getState().mine).toMatchObject({ kind: "claimed" });
  });

  it("keeps the number linked when the wallet does not approve the unlink", async () => {
    const ctx = await connected();
    await ctx.effects.claim();
    vi.mocked(ctx.wallet.kit.sign).mockRejectedValueOnce({ code: -4, message: "no" });
    ctx.store.dispatch({ type: "REVOKE_REQUESTED" });
    await ctx.effects.revoke();
    expect(ctx.store.getState().mine).toMatchObject({ kind: "claimed", revokeError: "cancelled" });

    vi.mocked(ctx.wallet.kit.network).mockResolvedValueOnce(ELSEWHERE);
    ctx.store.dispatch({ type: "REVOKE_RETRY" });
    await ctx.effects.revoke();
    expect(ctx.store.getState().mine).toMatchObject({ revokeError: "wrong_network" });

    ctx.store.dispatch({ type: "REVOKE_RETRY" });
    await ctx.effects.revoke();
    expect(ctx.store.getState().mine).toMatchObject({ kind: "revoked" });
  });
});

describe("paying through the pay contract", () => {
  // Test wallets made in an earlier test have no dollars: make new ones.
  beforeEach(() => clearGuestKeys());

  const DIRECTORY = {
    rpcUrl: "https://rpc.example",
    contractId: "CDIRECTORY",
    attester: stranger.publicKey(),
  };
  const ISSUER = stranger.publicKey();
  const XLM = { code: "XLM", contractId: "CXLM", issuer: null };
  const USDC = { code: "USDC", contractId: "CUSDC", issuer: ISSUER };
  const PAY = { payContractId: "CPAY", assets: [XLM, USDC] };
  const HASH = "cd".repeat(32);
  const NEW = new Date().toISOString();

  const linked = (to = owner.publicKey(), since?: string): ResolveResult => ({
    status: "found",
    path: "blind",
    e164: OWN,
    record: record(to, since),
    destination: to,
  });
  const refuse = (reason: DirectoryErrorReason) => async () =>
    Promise.reject(new DirectoryError(reason));

  /** A payment to OWN is being sent, in dollars unless `currency` says otherwise. */
  async function sending(
    sdkOver: Partial<Sdk> = {},
    over: { currency?: "XLM"; since?: string; wallet?: Partial<WalletKit> } = {},
  ) {
    const wallet = fakeWallet(over.wallet);
    const prepared: Transaction[] = [];
    const ctx = setup(
      {
        resolvePhone: vi.fn(async () => linked(owner.publicKey(), over.since)),
        prepareCheckedPayment: vi.fn(async (opts: Parameters<Sdk["prepareCheckedPayment"]>[0]) => {
          const tx = await buildPayment({ horizon, from: opts.from, to: opts.to, amountXlm: "1" });
          prepared.push(tx);
          return tx;
        }),
        submitSigned: vi.fn(async () => ({ hash: HASH })),
        checkPayerFunds: vi.fn(async () => "ok" as const),
        buildPayment: vi.fn(),
        submitPayment: vi.fn(),
        ...sdkOver,
      },
      undefined,
      over.wallet ? async () => wallet.kit : undefined,
      { directory: DIRECTORY, pay: PAY },
    );
    const { store, effects } = ctx;
    if (over.wallet) await effects.connectWallet(VARIAL, "pay");
    if (over.currency) store.dispatch({ type: "CURRENCY_CHOSEN", currency: over.currency });
    store.dispatch({ type: "ENTRY_PASTED", country: "GB", national: "7700900214" });
    const l = store.getState().pay.lookup;
    if (l.status !== "looking") throw new Error("expected looking");
    await effects.lookup(l.seq, l.e164);
    store.dispatch({ type: "NOTE_CHANGED", note: "Lunch, thanks" });
    store.dispatch({ type: "REVIEW", now: Date.now() });
    store.dispatch({ type: "SEND_CONFIRMED" });
    return { ...ctx, wallet, prepared };
  }

  it("sends dollars with the note inside, and lets Stellar check the link", async () => {
    const { store, effects, sdk, prepared } = await sending();
    await effects.send();
    expect(sdk.prepareCheckedPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        rpcUrl: DIRECTORY.rpcUrl,
        payContractId: "CPAY",
        attester: DIRECTORY.attester,
        identifier: "c".repeat(64),
        from: getPayerKey()!.publicKey(),
        to: owner.publicKey(),
        assetId: "CUSDC",
        amount: "1",
        note: "Lunch, thanks",
        // The number has been linked for a month, so no caution was shown.
        acceptNewOwner: false,
      }),
    );
    // Signed here, and submitted as it was built. No plain payment is involved.
    expect(sdk.submitSigned).toHaveBeenCalledWith(DIRECTORY.rpcUrl, prepared[0]);
    expect(prepared[0]!.signatures).toHaveLength(1);
    expect(sdk.buildPayment).not.toHaveBeenCalled();
    expect(sdk.resolvePhone).toHaveBeenCalledTimes(1); // the contract checks, not a second look-up
    expect(store.getState().pay.tray).toMatchObject({
      kind: "receipt",
      currency: "USDC",
      hash: HASH,
      note: "Lunch, thanks",
    });
    expect(store.getState().activity).toMatchObject([{ kind: "sent", currency: "USDC" }]);
  });

  it("pays in XLM when that was chosen, and says when the caution was shown", async () => {
    const { effects, sdk } = await sending({}, { currency: "XLM", since: NEW });
    await effects.send();
    expect(sdk.prepareCheckedPayment).toHaveBeenCalledWith(
      expect.objectContaining({ assetId: "CXLM", acceptNewOwner: true }),
    );
  });

  it("says in plain words why the contract refused, and sends nothing", async () => {
    const elsewhere = Keypair.random().publicKey();
    const none: ResolveResult = { status: "none", path: "blind" };
    const cases: Array<[DirectoryErrorReason, ResolveResult, object]> = [
      // The link changed: a new look-up says what it is now.
      ["not_found", none, { kind: "outcome", outcome: "none" }],
      ["recipient_changed", linked(elsewhere), { kind: "outcome", outcome: "moved" }],
      ["new_owner", linked(), { kind: "outcome", outcome: "moved" }],
      // The link is fine and the payment is not.
      ["no_line", linked(), { kind: "failed", reason: "no_line", unknown: false }],
      ["not_enough", linked(), { kind: "failed", reason: "not_enough", unknown: false }],
      ["fee_too_high", linked(), { kind: "failed", reason: "refused", unknown: false }],
      ["unavailable", linked(), { kind: "failed", reason: "refused", unknown: false }],
    ];
    for (const [reason, again, tray] of cases) {
      const resolvePhone = vi.fn(async () => again).mockResolvedValueOnce(linked());
      const { store, effects, sdk } = await sending({
        resolvePhone,
        prepareCheckedPayment: vi.fn(refuse(reason)),
      });
      await effects.send();
      expect(store.getState().pay.tray, reason).toMatchObject(tray);
      expect(sdk.submitSigned, reason).not.toHaveBeenCalled();
      expect(store.getState().activity, reason).toEqual([]);
    }
  });

  it("tells a payment that failed on Stellar from one that nobody can confirm", async () => {
    const none: ResolveResult = { status: "none", path: "blind" };
    const run = async (reason: DirectoryErrorReason, again: ResolveResult) => {
      const resolvePhone = vi.fn(async () => again).mockResolvedValueOnce(linked());
      const ctx = await sending({ resolvePhone, submitSigned: vi.fn(refuse(reason)) });
      await ctx.effects.send();
      return ctx.store.getState();
    };
    // The owner unlinked after the payment was signed: Stellar ran it, and moved nothing.
    const unlinked = await run("failed", none);
    expect(unlinked.pay.tray).toMatchObject({ kind: "outcome", outcome: "none" });
    expect(unlinked.activity).toEqual([]);

    const failed = await run("failed", linked());
    expect(failed.pay.tray).toMatchObject({ kind: "failed", reason: "refused", unknown: false });
    expect(failed.pay.tray).toHaveProperty("href", expect.stringContaining("/tx/"));

    const never = await run("not_included", linked());
    expect(never.pay.tray).toMatchObject({ kind: "failed", unknown: false });
    expect(never.activity).toEqual([]);

    const unsure = await run("timeout", linked());
    expect(unsure.pay.tray).toMatchObject({ kind: "failed", unknown: true });
    expect(unsure.activity).toMatchObject([{ kind: "unconfirmed", currency: "USDC" }]);
  });

  it("has the person's own wallet approve the same payment, when it can pay", async () => {
    const { store, effects, sdk, wallet, prepared } = await sending({}, { wallet: {} });
    await effects.send();
    expect(sdk.checkPayerFunds).toHaveBeenCalledWith(
      expect.objectContaining({ account: wallet.key.publicKey(), amount: "1", asset: USDC }),
    );
    expect(sdk.createGuestKeys).not.toHaveBeenCalled();
    const [signature] = prepared[0]!.signatures;
    expect(wallet.key.verify(prepared[0]!.hash(), signature!.signature)).toBe(true);
    expect(store.getState().pay.tray).toMatchObject({ kind: "receipt", currency: "USDC" });

    // A wallet that says no sends nothing.
    const no = await sending({}, { wallet: { sign: async () => Promise.reject({ code: -4 }) } });
    await no.effects.send();
    expect(no.store.getState().pay.tray).toMatchObject({ kind: "failed", reason: "cancelled" });
    expect(no.sdk.submitSigned).not.toHaveBeenCalled();
  });

  it("links a number so that it can be paid in dollars, and reads contract payments", async () => {
    const { store, effects, sdk } = setup({}, undefined, undefined, {
      directory: DIRECTORY,
      pay: PAY,
    });
    store.dispatch({ type: "TAKE_NUMBER" });
    await effects.claim();
    expect(sdk.claimDemoNumber).toHaveBeenCalledWith(expect.objectContaining({ pay: PAY }));
    const stop = effects.startWatcher(owner.publicKey());
    expect(sdk.watchPayments).toHaveBeenCalledWith(expect.objectContaining(PAY));
    stop();
  });
});
