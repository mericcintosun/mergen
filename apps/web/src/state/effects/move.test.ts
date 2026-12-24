import type { MoveResult, Owner } from "@mergenpay/sdk";
import { Address, Keypair, Networks, xdr } from "@stellar/stellar-sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Sdk } from "../effects";
import type { ChangeFailure, State } from "../machine";
import {
  OWN,
  PASSKEY,
  TEST,
  THEIRS,
  addressOf,
  approvedBy,
  claimBy,
  config,
  deferred,
  demoPlace,
  hashOf,
  keys,
  linkedState,
  linkedTo,
  mineOf,
  recordView,
  setup,
  signedBy,
  txHref,
  watch,
  type World,
} from "../test-kit";
import { clearGuestKeys, getSecondOwnerKey, setGuestKeys } from "../wallets/key-vault";
import type { Wallet, WalletKind } from "../wallets/types";

beforeEach(() => {
  clearGuestKeys();
  setGuestKeys(keys);
});

const IDENTIFIER = "c".repeat(64);
const addressIn = (owner: Owner) => (owner instanceof Keypair ? owner.publicKey() : owner.address);
const signsEntries = (owner: Owner) =>
  owner instanceof Keypair || owner.signAuthEntry !== undefined;

/** One call for `address` to approve, with nothing signed. */
function entryFor(address: string): string {
  const credentials = new xdr.SorobanAddressCredentials({
    address: new Address(address).toScAddress(),
    nonce: 1n,
    signatureExpirationLedger: 0,
    signature: xdr.ScVal.scvVoid(),
  });
  const call = new xdr.InvokeContractArgs({
    contractAddress: new Address(address).toScAddress(),
    functionName: "move_to",
    args: [],
  });
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(credentials),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(call),
      subInvocations: [],
    }),
  }).toXdr("base64");
}

/** Asks both wallets the way the SDK does: one approves its part, the other sends. */
const moveNumber: Sdk["moveNumber"] = async ({ from, to }) => {
  const [sender, other] = signsEntries(from) ? [to, from] : [from, to];
  if (!(other instanceof Keypair)) {
    const options = { networkPassphrase: Networks.TESTNET, validUntilLedger: 120 };
    try {
      await other.signAuthEntry!(entryFor(other.address), options);
    } catch {
      return { ok: false, error: "declined" };
    }
  }
  if (!(await approvedBy(sender))) return { ok: false, error: "declined" };
  return { ok: true, hash: hashOf("3"), record: recordView({ owner: addressIn(to) }) };
};

/** The app with a number that leads to `from`, and the press that moves it. */
function linked(from: Wallet, world: World = {}) {
  const app = setup({
    ...world,
    state: linkedState(from),
    sdk: { moveNumber, ...world.sdk },
  });
  const move = async (how: WalletKind, to: Wallet | null = null) => {
    app.dispatch({ type: "MOVE_REQUESTED", to });
    await app.effects.move(how);
  };
  return { app, move };
}

/** The wallet for somebody who moves their number from one test wallet to another. */
const SECOND = { kind: "test", second: true } as const;
const problemOf = (state: State) => mineOf(state, "linked").problem;
const stagesOf = (app: ReturnType<typeof setup>) =>
  watch(app.store, ({ mine }) => ("stage" in mine ? mine.stage : mine.kind));

describe("moving a number", () => {
  it("from a test wallet to one that is made for it: money first, one approval", async () => {
    const { app, move } = linked(TEST, { sdk: { checkPayerFunds: async () => "no_account" } });
    const stages = stagesOf(app);
    await move("passkey");
    expect(stages).toEqual(["wallet", "money", "linking", "approve", "linking", "linked"]);
    expect(app.passkeys.make).toHaveBeenCalledTimes(1);
    const [call] = vi.mocked(app.sdk.moveNumber).mock.calls[0]!;
    expect(call).toMatchObject({
      identifier: IDENTIFIER,
      directory: config.directory,
      pay: config.pay,
      to: { address: PASSKEY.address },
    });
    expect(call.from).toBe(keys.owner);
    expect(app.state().mine).toMatchObject({
      kind: "linked",
      claim: { number: OWN, wallet: PASSKEY, record: { owner: PASSKEY.address, mark: 40_217 } },
      problem: null,
    });
    expect(app.state().guide.done.move).toBe(true);
    expect(app.state().activity[0]).toMatchObject({ kind: "moved", href: txHref(hashOf("3")) });
    expect(app.state().wallets).toMatchObject({
      passkey: { address: PASSKEY.address },
      source: "passkey",
    });
  });

  it("gives a wallet that it makes some test dollars, once", async () => {
    const { app, move } = linked(TEST);
    const signed = vi.mocked(app.passkeys.sign);
    signed.mockResolvedValueOnce("cancelled");
    await move("passkey");
    expect(app.sdk.prepareTestDollars).not.toHaveBeenCalled();

    // The wallet was made by the first try, and it still has only XLM.
    await move("passkey", PASSKEY);
    await vi.waitFor(() => expect(app.sdk.submitPayment).toHaveBeenCalledTimes(1));
    expect(app.sdk.prepareTestDollars).toHaveBeenCalledWith(
      expect.objectContaining({ account: PASSKEY.address }),
    );
    await move("test");
    await move("passkey", PASSKEY);
    expect(app.sdk.prepareTestDollars).toHaveBeenCalledTimes(1);
  });

  it("shows the balance of a wallet it makes only when its test dollars are settled", async () => {
    const trade = deferred<void>();
    const submitPayment = async () => {
      await trade.promise;
      return { hash: hashOf("5"), ledger: 1 };
    };
    const { app, move } = linked(TEST, { sdk: { submitPayment } });
    // The wallet the number leaves is not new: its balance shows as ever.
    await app.effects.readBalance();
    expect(app.state().balance).toEqual({ USDC: 20, XLM: 100 });

    await move("passkey");
    await vi.waitFor(() => expect(app.sdk.submitPayment).toHaveBeenCalledTimes(1));
    await app.effects.readBalance();
    expect(app.state().mine).toMatchObject({ kind: "linked", claim: { wallet: PASSKEY } });
    expect(app.state().balance).toBeNull();
    trade.resolve();
    await vi.waitFor(() => expect(app.state().balance).toEqual({ USDC: 20, XLM: 100 }));
  });

  it("shows no late answer about the wallet that the number has left", async () => {
    const late = deferred<{ XLM: string; USDC: string }>();
    const { app, move } = linked(TEST, {
      sdk: {
        readBalances: ({ account }) =>
          account === addressOf("owner") ? late.promise : Promise.resolve({ XLM: "1", USDC: "2" }),
      },
    });
    const asked = app.effects.readBalance();
    await move("passkey", PASSKEY);
    await app.effects.readBalance();
    late.resolve({ XLM: "100", USDC: "20" });
    await asked;
    expect(app.state().balance).toEqual({ USDC: 2, XLM: 1 });
  });

  it("to the wallet that is open already, without making another", async () => {
    const { app, move } = linked(PASSKEY);
    await move("test");
    expect(app.state().mine).toMatchObject({ claim: { wallet: TEST } });
    // The wallet that gives the number away approves only its part, inside our transaction.
    expect(app.passkeys.signAuthEntry).toHaveBeenCalledWith(expect.anything(), 120);
    expect(app.passkeys.sign).not.toHaveBeenCalled();

    await move("passkey", PASSKEY);
    expect(app.state().mine).toMatchObject({ claim: { wallet: PASSKEY } });
    expect(app.passkeys.make).not.toHaveBeenCalled();
  });

  it("between the passkey wallet and one the person already has: both approve", async () => {
    const there = linked(PASSKEY);
    const asked = watch(there.app.store, ({ mine }) =>
      mine.kind === "moving" && mine.stage === "approve" ? mine.asked : null,
    );
    await there.move("own", THEIRS);
    // The screen can say whose turn it is.
    expect(asked.filter((wallet) => wallet !== null)).toEqual([PASSKEY, THEIRS]);
    expect(there.app.passkeys.signAuthEntry).toHaveBeenCalledTimes(1);
    expect(there.app.kit.sign).toHaveBeenCalledTimes(1);
    expect(there.app.state().mine).toMatchObject({ claim: { wallet: THEIRS } });

    const back = linked(THEIRS);
    await back.move("passkey");
    expect(back.app.passkeys.signAuthEntry).toHaveBeenCalledTimes(1);
    expect(back.app.kit.sign).toHaveBeenCalledTimes(1);
    expect(back.app.state().mine).toMatchObject({ claim: { wallet: PASSKEY } });
  });

  it("between a test wallet and one the person already has: theirs approves", async () => {
    const { app, move } = linked(TEST);
    await move("own", THEIRS);
    expect(app.state().mine).toMatchObject({ claim: { wallet: THEIRS } });
    await move("test");
    expect(app.state().mine).toMatchObject({ claim: { wallet: TEST } });
    expect(app.kit.sign).toHaveBeenCalledTimes(2);
  });

  it("makes the test wallets when there are none yet", async () => {
    clearGuestKeys();
    const { app, move } = linked(PASSKEY);
    await move("test");
    expect(app.sdk.createGuestKeys).toHaveBeenCalledTimes(1);
    expect(app.state().mine).toMatchObject({ claim: { wallet: TEST } });
  });

  it("from one test wallet to another, for a browser without passkeys, and back", async () => {
    const { app, move } = linked(TEST);
    const stages = stagesOf(app);
    await move("test");
    // Nobody is asked to approve: this page has the keys of both.
    expect(stages).toEqual(["wallet", "linking", "linked"]);
    const second = getSecondOwnerKey()!;
    expect(app.sdk.fundAccount).toHaveBeenCalledTimes(1);
    expect(app.sdk.fundAccount).toHaveBeenCalledWith(
      expect.objectContaining({ address: second.publicKey() }),
    );
    const [there] = vi.mocked(app.sdk.moveNumber).mock.calls[0]!;
    expect(there.from).toBe(keys.owner);
    expect(there.to).toBe(second);
    expect(app.state().mine).toMatchObject({
      kind: "linked",
      claim: { wallet: SECOND, record: { owner: second.publicKey(), mark: 40_217 } },
      problem: null,
    });
    expect(app.state().guide.done.move).toBe(true);

    await move("test");
    const [back] = vi.mocked(app.sdk.moveNumber).mock.calls[1]!;
    expect(back.from).toBe(second);
    expect(back.to).toBe(keys.owner);
    expect(app.state().mine).toMatchObject({
      claim: { wallet: TEST, record: { owner: addressOf("owner") } },
    });
    // The secret of neither is in the state.
    for (const key of [second, keys.owner])
      expect(JSON.stringify(app.state())).not.toContain(key.secret());

    // The faucet fills up a wallet that has spent a little, and the app would show that as money
    // for the number. The second one has its money already, so it is not asked again.
    await move("test");
    expect(app.state().mine).toMatchObject({ claim: { wallet: SECOND } });
    expect(app.sdk.fundAccount).toHaveBeenCalledTimes(1);
  });

  it("is turned off by the second test wallet when that one has it", async () => {
    const { app, move } = linked(TEST);
    await move("test");
    app.dispatch({ type: "UNLINK_REQUESTED" });
    await app.effects.unlink();
    expect(vi.mocked(app.sdk.revokeDemoNumber).mock.calls[0]![0].owner).toBe(getSecondOwnerKey());
    expect(app.state().mine).toMatchObject({ kind: "unlinked", claim: { wallet: SECOND } });
  });

  it("tells the passkey wallet what it has now", async () => {
    const { app, move } = linked(TEST);
    await move("passkey");
    expect(app.passkeys.remember).toHaveBeenLastCalledWith({
      number: { e164: OWN, identifier: IDENTIFIER, source: "demo" },
      people: {},
    });
    await move("test");
    expect(app.passkeys.remember).toHaveBeenLastCalledWith({ number: null, people: {} });
  });
});

describe("a move that does not happen", () => {
  it("leaves the number where it was, with the reason of the wallet that said no", async () => {
    const cases: Array<[Wallet, WalletKind, Wallet | null, World, ChangeFailure]> = [
      [TEST, "passkey", null, { passkeys: { sign: async () => "cancelled" } }, "cancelled"],
      [TEST, "passkey", null, { passkeys: { sign: async () => "wallet_failed" } }, "wallet_failed"],
      [
        PASSKEY,
        "test",
        null,
        { passkeys: { signAuthEntry: () => Promise.reject({ reason: "cancelled" }) } },
        "cancelled",
      ],
      [
        PASSKEY,
        "own",
        THEIRS,
        { wallets: { sign: (_id, text) => signedBy(keys.stranger, text) } },
        "other_account",
      ],
      [
        THEIRS,
        "test",
        null,
        { wallets: { sign: () => Promise.reject(new Error("not installed")) } },
        "no_answer",
      ],
    ];
    for (const [from, how, to, world, reason] of cases) {
      const { app, move } = linked(from, world);
      await move(how, to);
      expect(app.state().mine).toEqual({
        kind: "linked",
        claim: claimBy(from),
        problem: { what: "move", reason },
      });
      expect(app.state().guide.done.move).toBe(false);
    }
  });

  it("does not call a wallet that could not sign one whose owner said no", async () => {
    const signAuthEntry = () => Promise.reject({ reason: "busy" });
    const { app, move } = linked(PASSKEY, { passkeys: { signAuthEntry } });
    await move("test");
    expect(problemOf(app.state())?.reason).toBe("wallet_failed");
  });

  it("stops before it starts when the new wallet is not there or cannot pay", async () => {
    const cases: Array<[World, ChangeFailure]> = [
      [{ passkeys: { make: async () => ({ ok: false, reason: "cancelled" }) } }, "cancelled"],
      [{ passkeys: { make: async () => ({ ok: false, reason: "unsupported" }) } }, "wallet_failed"],
      // Made just now, it has no account: it goes to the faucet unasked.
      [{ sdk: { fundAccount: async () => false } }, "no_money"],
    ];
    for (const [world, reason] of cases) {
      const { app, move } = linked(TEST, world);
      await move("passkey");
      expect(problemOf(app.state())).toEqual({ what: "move", reason });
      expect(app.sdk.checkPayerFunds).not.toHaveBeenCalled();
      expect(app.sdk.moveNumber).not.toHaveBeenCalled();
    }
    // A person's own wallet may have an account already, so it is asked about first.
    const asked: Array<[World, ChangeFailure]> = [
      [{ sdk: { checkPayerFunds: async () => "not_enough" } }, "low_funds"],
      [
        { sdk: { checkPayerFunds: async () => "no_account", fundAccount: async () => false } },
        "no_money",
      ],
      [{ sdk: { checkPayerFunds: () => Promise.reject(new Error("offline")) } }, "failed"],
    ];
    for (const [world, reason] of asked) {
      const { app, move } = linked(TEST, world);
      await move("own", THEIRS);
      expect(problemOf(app.state())).toEqual({ what: "move", reason });
      expect(app.sdk.moveNumber).not.toHaveBeenCalled();
    }
    const elsewhere = linked(TEST, { wallets: { network: async () => Networks.PUBLIC } });
    await elsewhere.move("own", THEIRS);
    expect(problemOf(elsewhere.app.state())?.reason).toBe("wrong_network");
  });

  it("says so when there is no test money for a new test wallet", async () => {
    clearGuestKeys();
    const createGuestKeys = () => Promise.reject(new Error("no money today"));
    const { app, move } = linked(PASSKEY, { sdk: { createGuestKeys } });
    await move("test");
    expect(problemOf(app.state())?.reason).toBe("no_money");
  });

  it("goes on with the same second test wallet after its money did not come", async () => {
    const { app, move } = linked(TEST, { sdk: { checkPayerFunds: async () => "no_account" } });
    vi.mocked(app.sdk.fundAccount).mockResolvedValueOnce(false);
    await move("test");
    expect(problemOf(app.state())).toEqual({ what: "move", reason: "no_money" });
    expect(app.sdk.moveNumber).not.toHaveBeenCalled();
    expect(app.state().mine).toMatchObject({ claim: { wallet: TEST } });

    // Still nothing in it, so the faucet is asked again.
    await move("test");
    const [first, again] = vi.mocked(app.sdk.fundAccount).mock.calls.map(([asked]) => asked);
    expect(again!.address).toBe(first!.address);
    expect(app.state().mine).toMatchObject({ claim: { wallet: SECOND } });
  });

  it("keeps apart what the person can do something about", async () => {
    const answers: Array<[Extract<MoveResult, { ok: false }>["error"], ChangeFailure]> = [
      ["low_reserve", "low_funds"],
      ["same_wallet", "failed"],
      ["unavailable", "failed"],
      ["declined", "failed"],
    ];
    for (const [error, reason] of answers) {
      const answer = async () => ({ ok: false, error }) as MoveResult;
      const { app, move } = linked(TEST, { sdk: { moveNumber: answer } });
      await move("passkey");
      expect(problemOf(app.state())?.reason, error).toBe(reason);
    }
    const thrown = linked(TEST, { sdk: { moveNumber: () => Promise.reject(new Error("x")) } });
    await thrown.move("passkey");
    expect(problemOf(thrown.app.state())?.reason).toBe("failed");
  });

  it("shows what is in the wallet that was made for it, once that one is on the screen", async () => {
    const { app, move } = linked(TEST);
    vi.mocked(app.sdk.moveNumber).mockResolvedValueOnce({ ok: false, error: "unavailable" });
    await move("passkey");
    // The number is still with the test wallet, and so is the figure on the screen.
    expect(app.sdk.readBalances).not.toHaveBeenCalled();
    app.dispatch({ type: "START_OVER" });
    await app.effects.readBalance();
    expect(app.sdk.readBalances).toHaveBeenCalledWith(
      expect.objectContaining({ account: PASSKEY.address }),
    );
    expect(app.state().balance).toEqual({ USDC: 20, XLM: 100 });
  });

  it("drops an approval that comes after the person stopped waiting", async () => {
    const answer = deferred<null>();
    const { app, move } = linked(TEST, { passkeys: { sign: () => answer.promise } });
    const done = move("passkey");
    await vi.waitFor(() => expect(app.state().mine).toMatchObject({ stage: "approve" }));
    app.effects.stopChange();
    expect(problemOf(app.state())).toEqual({ what: "move", reason: "stopped" });
    const before = app.state();
    answer.resolve(null);
    await done;
    expect(app.state()).toBe(before);
    expect(app.state().mine).toMatchObject({ claim: { wallet: TEST } });
  });
});

describe("a move that nobody could say the end of", () => {
  const lost: MoveResult = { ok: false, error: "timeout", hash: hashOf("e") };

  it("is settled by the directory: it worked, or it did not", async () => {
    const worked = linked(TEST, {
      sdk: { moveNumber: async () => lost, readDirectory: async () => linkedTo(PASSKEY.address) },
    });
    await worked.move("passkey");
    expect(worked.app.sdk.readDirectory).toHaveBeenCalledWith(IDENTIFIER, demoPlace());
    expect(worked.app.state().mine).toMatchObject({
      kind: "linked",
      claim: { number: OWN, wallet: PASSKEY, record: { owner: PASSKEY.address } },
      problem: null,
    });
    expect(worked.app.state().activity[0]).toMatchObject({ href: txHref(hashOf("e")) });

    const still = async () => linkedTo(addressOf("owner"));
    const not = linked(TEST, { sdk: { moveNumber: async () => lost, readDirectory: still } });
    await not.move("passkey");
    expect(problemOf(not.app.state())).toEqual({ what: "move", reason: "failed" });
  });

  it("is called unknown when the directory cannot be asked either", async () => {
    const readDirectory = async () => ({ status: "unavailable" as const });
    const { app, move } = linked(TEST, { sdk: { moveNumber: async () => lost, readDirectory } });
    await move("passkey");
    expect(problemOf(app.state())).toEqual({ what: "move", reason: "unknown" });
  });

  it("is seen on the next try when it had worked after all", async () => {
    const { app, move } = linked(TEST);
    vi.mocked(app.sdk.moveNumber).mockResolvedValueOnce(lost);
    vi.mocked(app.sdk.readDirectory).mockResolvedValueOnce({ status: "unavailable" });
    await move("passkey");
    expect(problemOf(app.state())?.reason).toBe("unknown");

    // The number does not lead to the old wallet any more, so there is nothing to move: the
    // SDK answers "not_found". Without a look at the directory no later try could ever work.
    vi.mocked(app.sdk.moveNumber).mockResolvedValueOnce({ ok: false, error: "not_found" });
    vi.mocked(app.sdk.readDirectory).mockResolvedValueOnce(linkedTo(PASSKEY.address));
    await move("passkey", PASSKEY);
    expect(app.state().mine).toMatchObject({ kind: "linked", claim: { wallet: PASSKEY } });
  });
});
