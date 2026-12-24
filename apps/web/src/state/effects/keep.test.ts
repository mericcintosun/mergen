import type { ClaimResult } from "@mergenpay/sdk";
import { Networks } from "@stellar/stellar-sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createActions } from "../actions";
import type { State } from "../machine";
import {
  DAY,
  FRIEND,
  NOW,
  OWN,
  PASSKEY,
  PROOF_REQUEST,
  REAL,
  SMART,
  TELEGRAM,
  TEST,
  THEIRS,
  addressOf,
  config,
  deferred,
  demoPlace,
  foundInfo,
  hashOf,
  iso,
  keys,
  linkedState,
  linkedTo,
  mineOf,
  ownLinkedState,
  recordView,
  run,
  setup,
  signedBy,
  txHref,
  watch,
  type App,
  type World,
} from "../test-kit";
import { setGuestKeys } from "../wallets/key-vault";
import type { Wallet } from "../wallets/types";

beforeEach(() => setGuestKeys(keys));

const IDENTIFIER = "c".repeat(64);
const LONGER = iso(NOW + 60 * DAY);

/** The app with a linked number, and the press on "Keep it longer". */
function withNumber(state: State, world: World = {}) {
  const app = setup({ ...world, state });
  const stages = watch(app.store, ({ mine }) => ("stage" in mine ? mine.stage : mine.kind));
  const problem = () => mineOf(app.state(), "linked").problem;
  const until = () => mineOf(app.state(), "linked").claim.record.expiresAt;
  const keep = async () => {
    app.dispatch({ type: "KEEP_REQUESTED" });
    await app.effects.keep();
  };
  return { app, stages, problem, until, keep };
}

/** The number service gives the same number again, and Stellar takes it. */
const again = (owner: string): Partial<World["sdk"]> => {
  const { claimDemoNumber } = setup().sdk;
  return {
    claimDemoNumber: async (asked) => {
      const result = await claimDemoNumber(asked);
      return result.ok ? { ...result, record: recordView({ owner, expiresAt: LONGER }) } : result;
    },
  };
};
const madeUp = (world: World = {}, wallet: Wallet = PASSKEY) =>
  withNumber(linkedState(wallet), world);

describe("keeping a made-up number for longer", () => {
  it("asks for the same number and the same wallet, and shows the new end", async () => {
    const { app, stages, until, keep } = madeUp({ sdk: again(PASSKEY.address) });
    await keep();
    expect(app.sdk.claimDemoNumber).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        number: OWN,
        owner: expect.objectContaining({ address: PASSKEY.address }),
        directory: config.directory,
      }),
    );
    expect(stages).toEqual(["linking", "approve", "linking", "linked"]);
    expect(app.passkeys.sign).toHaveBeenCalledTimes(1);
    expect(app.state().mine).toMatchObject({ kind: "linked", problem: null, kept: true });
    expect(until()).toBe(LONGER);
    expect(app.state().activity[0]).toMatchObject({
      kind: "kept",
      number: OWN,
      href: txHref(hashOf("1")),
    });
    // Nobody has to show anything for a number that nobody has.
    expect(app.sdk.startNumberProof).not.toHaveBeenCalled();
    expect(app.loadProver).not.toHaveBeenCalled();
  });

  it("works in whatever wallet the number is", async () => {
    for (const wallet of [TEST, SMART, THEIRS]) {
      const owner = wallet.kind === "test" ? addressOf("owner") : wallet.address;
      const { until, keep } = madeUp({ sdk: again(owner) }, wallet);
      await keep();
      expect(until(), wallet.kind).toBe(LONGER);
    }
  });

  it("changes nothing when the wallet does not approve", async () => {
    const refused = madeUp({ passkeys: { sign: async () => "cancelled" } });
    await refused.keep();
    expect(refused.problem()).toEqual({ what: "keep", reason: "cancelled", retryUntil: null });
    expect(refused.until()).toBe(iso(NOW + 30 * DAY));

    const other = madeUp({ wallets: { sign: (_id, xdr) => signedBy(keys.stranger, xdr) } }, THEIRS);
    await other.keep();
    expect(other.problem()?.reason).toBe("other_account");

    const elsewhere = madeUp({ wallets: { network: async () => Networks.PUBLIC } }, THEIRS);
    await elsewhere.keep();
    expect(elsewhere.problem()?.reason).toBe("wrong_network");
    expect(elsewhere.app.sdk.claimDemoNumber).not.toHaveBeenCalled();
  });

  it("gives a wallet that ran out some test money first, and says when it cannot", async () => {
    const empty = madeUp({
      sdk: { ...again(PASSKEY.address), checkPayerFunds: async () => "no_account" },
    });
    await empty.keep();
    expect(empty.app.sdk.fundAccount).toHaveBeenCalledTimes(1);
    expect(empty.until()).toBe(LONGER);

    const dry = madeUp({
      sdk: { checkPayerFunds: async () => "no_account", fundAccount: async () => false },
    });
    await dry.keep();
    expect(dry.problem()?.reason).toBe("no_money");
    const low = madeUp({ sdk: { checkPayerFunds: async () => "not_enough" } });
    await low.keep();
    expect(low.problem()?.reason).toBe("low_funds");
  });

  it("says why when it did not work, and when to try again", async () => {
    const after = async (claimDemoNumber: () => Promise<ClaimResult>) => {
      const { problem, keep } = madeUp({ sdk: { claimDemoNumber } });
      await keep();
      return problem();
    };
    const said = async (error: "taken" | "low_reserve" | "pool_exhausted" | "unavailable") =>
      (await after(async () => ({ ok: false, error })))?.reason;
    expect(await said("taken")).toBe("taken");
    expect(await said("low_reserve")).toBe("low_funds");
    expect(await said("pool_exhausted")).toBe("failed");
    expect(await said("unavailable")).toBe("failed");
    expect((await after(() => Promise.reject(new Error("offline"))))?.reason).toBe("failed");
    expect(
      await after(async () => ({ ok: false, error: "rate_limited", retryAfter: 60 })),
    ).toMatchObject({ reason: "rate_limited", retryUntil: NOW + 60_000 });
  });

  it("cannot be done by a test wallet whose key has gone with the page", async () => {
    setGuestKeys({ owner: null, payer: null } as unknown as typeof keys);
    const { app, problem, keep } = madeUp({}, TEST);
    await keep();
    expect(problem()?.reason).toBe("failed");
    expect(app.sdk.claimDemoNumber).not.toHaveBeenCalled();
  });

  it("can be left while the wallet has not answered, and what comes later is dropped", async () => {
    const answer = deferred<string>();
    const { app, problem, keep } = madeUp({ wallets: { sign: () => answer.promise } }, THEIRS);
    const done = keep();
    await vi.waitFor(() => expect(app.state().mine).toMatchObject({ stage: "approve" }));
    app.effects.stopChange();
    expect(problem()?.reason).toBe("stopped");
    const before = app.state();
    answer.resolve("too late");
    await done;
    expect(app.state()).toBe(before);
  });

  it("does nothing without the press, and only one thing after two", async () => {
    const { app } = madeUp({ sdk: again(PASSKEY.address) });
    await app.effects.keep();
    expect(app.sdk.claimDemoNumber).not.toHaveBeenCalled();
    app.dispatch({ type: "KEEP_REQUESTED" });
    await Promise.all([app.effects.keep(), app.effects.keep()]);
    expect(app.sdk.claimDemoNumber).toHaveBeenCalledTimes(1);
  });
});

describe("when nobody could say how it ended", () => {
  const lost = { ok: false, error: "timeout", hash: hashOf("e") } as const;
  const after = async (readDirectory: NonNullable<World["sdk"]>["readDirectory"]) => {
    const claimDemoNumber = async () => ({ ...lost, number: OWN, identifier: IDENTIFIER });
    const kept = madeUp({ sdk: { claimDemoNumber, readDirectory } });
    await kept.keep();
    return kept;
  };

  it("believes the directory: the link lasts longer, so it worked", async () => {
    const expiresAt = Date.parse(LONGER) / 1000;
    const { app, until } = await after(async () => linkedTo(PASSKEY.address, { expiresAt }));
    expect(app.sdk.readDirectory).toHaveBeenCalledWith(IDENTIFIER, demoPlace());
    expect(until()).toBe(LONGER);
    expect(app.state().mine).toMatchObject({ kept: true });
    expect(app.state().activity[0]).toMatchObject({ kind: "kept", href: txHref(hashOf("e")) });
  });

  it("says that it does not know while the end is the old one, or nobody answers", async () => {
    for (const read of [
      async () => linkedTo(PASSKEY.address),
      async () => ({ status: "none" }) as const,
      async () => ({ status: "unavailable" }) as const,
      () => Promise.reject(new Error("offline")),
    ]) {
      expect((await after(read)).problem()?.reason).toBe("unknown");
    }
  });
});

describe("keeping a number of the person's own for longer", () => {
  /** Telegram names the same number again, and the contract takes the proof. */
  const proven = (): World["sdk"] => {
    const { claimProvenNumber } = setup().sdk;
    return {
      claimProvenNumber: async (asked) => {
        const result = await claimProvenNumber(asked);
        const record = recordView({
          owner: PASSKEY.address,
          attester: TELEGRAM,
          expiresAt: LONGER,
        });
        return result.ok ? { ...result, record } : result;
      },
    };
  };
  /** The press, up to where the app waits for what Telegram says. */
  const asking = (world: World = {}, wallet: Wallet = PASSKEY) => {
    const own = withNumber(ownLinkedState(wallet), {
      ...world,
      sdk: { ...proven(), ...world.sdk },
    });
    return { ...own, done: own.keep() };
  };

  it("has the question for Telegram ready in the very moment of the press", () => {
    // A browser opens a window only from within the press. One awaited step would be too late.
    const { app } = withNumber(ownLinkedState());
    const question = createActions(app.store, app.effects).keepNumber();
    expect(question).toEqual({ clientId: "42", nonce: "nonce-1", practice: null });
    expect(app.sdk.startNumberProof).toHaveBeenCalledWith(
      expect.objectContaining({ directory: config.directory, owner: PASSKEY.address }),
    );

    const demo = madeUp();
    expect(createActions(demo.app.store, demo.app.effects).keepNumber()).toBeNull();
  });

  it("links it once more when Telegram has said that it is still theirs", async () => {
    const { app, stages, until, done } = asking();
    expect(app.loadProver).toHaveBeenCalledTimes(1);
    app.effects.answerProof("token");
    await done;
    expect(app.sdk.claimProvenNumber).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        owner: expect.objectContaining({ address: PASSKEY.address }),
        salt: PROOF_REQUEST.salt,
        idToken: "token",
        makeProof: expect.any(Function),
        directory: config.directory,
      }),
    );
    expect(app.sdk.claimDemoNumber).not.toHaveBeenCalled();
    expect(until()).toBe(LONGER);
    expect(app.state().mine).toMatchObject({
      kept: true,
      claim: { number: REAL, source: "telegram", record: { attester: TELEGRAM } },
    });
    expect(stages.slice(-5)).toEqual(["proof", "linking", "approve", "linking", "linked"]);
    // No service of ours hears of it, and what made the proof is let go.
    expect(app.request).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(app.prover.close).toHaveBeenCalled());
  });

  it("changes nothing when Telegram answers with another number", async () => {
    const { app, problem, until, done } = asking({
      sdk: { numberInToken: () => "+12125550199" },
    });
    app.effects.answerProof("the token of their other account");
    await done;
    expect(problem()?.reason).toBe("other_number");
    expect(until()).toBe(iso(NOW + 30 * DAY));
    // It stops before anything is asked for, sent or signed.
    expect(app.sdk.claimProvenNumber).not.toHaveBeenCalled();
    expect(app.sdk.checkPayerFunds).not.toHaveBeenCalled();
    expect(app.prover.prove).not.toHaveBeenCalled();
    expect(app.passkeys.sign).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(app.prover.close).toHaveBeenCalled());
  });

  it("leaves an answer that it cannot read to those who check it", async () => {
    const { problem, done, app } = asking({
      sdk: {
        numberInToken: () => null,
        claimProvenNumber: async () => ({ ok: false, error: "not_proven" }),
      },
    });
    app.effects.answerProof("not a token");
    await done;
    expect(problem()?.reason).toBe("not_proven");
  });

  it("goes back without a word when the person closes Telegram", async () => {
    const { app, done } = asking();
    app.effects.answerProof(null);
    await done;
    expect(app.state().mine).toEqual({ ...mineOf(ownLinkedState(), "linked") });
    expect(app.sdk.claimProvenNumber).not.toHaveBeenCalled();
    expect(app.sdk.claimDemoNumber).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(app.prover.close).toHaveBeenCalled());

    // The next press starts from the beginning.
    app.dispatch({ type: "KEEP_REQUESTED" });
    void app.effects.keep();
    expect(app.sdk.startNumberProof).toHaveBeenCalledTimes(2);
    expect(app.state().mine).toMatchObject({ kind: "keeping", proof: { nonce: "nonce-1" } });
  });

  it("waits for a press when the wallet has closed again meanwhile", async () => {
    const { app, until, done } = asking({ passkeys: { asks: () => true } });
    app.effects.answerProof("token");
    await vi.waitFor(() => expect(app.state().mine).toMatchObject({ stage: "confirm" }));
    expect(app.passkeys.sign).not.toHaveBeenCalled();
    expect(await app.effects.confirmLink()).toBe(true);
    await done;
    expect(until()).toBe(LONGER);
  });

  it("can be stopped while this device checks the answer", async () => {
    const proof = deferred<Uint8Array>();
    const { app, problem, done } = asking({ prover: { prove: () => proof.promise } });
    app.effects.answerProof("token");
    await vi.waitFor(() => expect(app.prover.prove).toHaveBeenCalled());
    expect(app.state().mine).toMatchObject({ kind: "keeping", stage: "proof", proof: null });
    app.effects.stopChange();
    expect(problem()?.reason).toBe("stopped");
    const left = app.state();
    proof.resolve(new Uint8Array(4));
    await done;
    expect(app.state()).toBe(left);
    expect(app.passkeys.sign).not.toHaveBeenCalled();
  });

  it("says since when the device has been checking, for a clock that goes on", async () => {
    let now = NOW;
    const proof = deferred<Uint8Array>();
    const { app, done } = asking({ prover: { prove: () => proof.promise }, now: () => now });
    now += 5_000; // that long the person was at Telegram
    app.effects.answerProof("token");
    await vi.waitFor(() => expect(app.prover.prove).toHaveBeenCalled());
    expect(app.state().mine).toMatchObject({ stage: "proof", checkingSince: NOW + 5_000 });
    proof.resolve(new Uint8Array(4));
    await done;
  });

  it("says when this device cannot do it, and when no device can", async () => {
    const weak = asking({
      prover: { prove: () => Promise.reject(new Error("too little memory")) },
    });
    weak.app.effects.answerProof("token");
    await weak.done;
    expect(weak.problem()?.reason).toBe("no_proof");
    const long = asking({
      prover: { prove: () => Promise.reject(new Error("Telegram's answer is too long: 1793")) },
    });
    long.app.effects.answerProof("token");
    await long.done;
    expect(long.problem()?.reason).toBe("name_too_long");
  });

  it("fails where no contract vouches for such numbers any more", async () => {
    const { problem, done } = asking({ sdk: { startNumberProof: () => null } });
    await done;
    expect(problem()?.reason).toBe("failed");
  });

  it("keeps what could give the number away out of the state", async () => {
    const { app, done } = asking();
    const seen = watch(app.store, (state) => JSON.stringify(state));
    app.effects.answerProof("the-token");
    await done;
    for (const state of [...seen, JSON.stringify(app.state())]) {
      expect(state).not.toContain("the-token");
      expect(state).not.toContain("salt");
    }
  });
});

describe("the note on this device, while the number is being changed", () => {
  const number = { e164: OWN, identifier: IDENTIFIER, source: "demo" };

  /** They go to Pay meanwhile, and pay a friend from the same wallet. */
  async function payFriend(app: App) {
    const friend = foundInfo({ owner: addressOf("stranger"), identifier: "f".repeat(64) }, FRIEND);
    app.dispatch({ type: "TAB_CHANGED", tab: "pay" });
    app.dispatch({ type: "ENTRY_PASTED", country: "GB", national: FRIEND.slice(3) });
    app.dispatch({ type: "LOOKUP_RESULT", seq: app.state().pay.seq, result: friend, at: NOW });
    app.dispatch({ type: "REVIEW", now: NOW });
    app.dispatch({ type: "SEND_CONFIRMED" });
    await app.effects.send();
    expect(app.state().pay.tray.kind).toBe("receipt");
  }

  it("still has it after a payment, so that the next visit finds it", async () => {
    const answer = deferred<ClaimResult>();
    const { app, keep } = madeUp({ sdk: { claimDemoNumber: () => answer.promise } });
    const done = keep();
    await payFriend(app);
    expect(app.state().mine.kind).toBe("keeping");
    // Who was paid is remembered as well: that is why a payment writes the note.
    expect(app.passkeys.remember).toHaveBeenCalledExactlyOnceWith({
      number,
      people: { ["f".repeat(64)]: { mark: 40_217, owner: addressOf("stranger") } },
    });
    answer.resolve({ ok: false, error: "unavailable" });
    await done;
  });

  it("has it until the change is done, whatever is being changed", () => {
    for (const change of [
      { type: "KEEP_REQUESTED" },
      { type: "MOVE_REQUESTED", to: TEST },
      { type: "UNLINK_REQUESTED" },
    ] as const) {
      const app = setup({ state: run(linkedState(PASSKEY), change) });
      app.effects.remember();
      expect(app.passkeys.remember, change.type).toHaveBeenCalledWith({ number, people: {} });
    }
  });
});
