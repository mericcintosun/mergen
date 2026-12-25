import {
  isPracticeNumber,
  type DirectoryRead,
  type MakeProof,
  type ResolveResult,
} from "@mergenpay/sdk";
import { proofInputs } from "@mergenpay/telegram-proof";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  NOW,
  OWN,
  PASSKEY,
  PRACTICE,
  PRACTICE_SALT,
  PRACTISED,
  PROOF_REQUEST,
  REAL,
  SMART,
  TELEGRAM,
  config,
  deferred,
  found,
  iso,
  linkedTo,
  mineOf,
  ownPlace,
  practising,
  setup,
  setupAt,
  start,
  watch,
  type App,
  type World,
} from "../test-kit";
import { clearGuestKeys } from "../wallets/key-vault";

beforeEach(clearGuestKeys);

/** The person has chosen their own number, and the app waits for what Telegram says. */
async function asking(world: World = {}) {
  const app = setup(world);
  const stages = watch(app.store, setupAt);
  const done = start(app, "passkey", "telegram");
  await vi.waitFor(() => expect(mineOf(app.state(), "setup").proof).not.toBeNull());
  return { app, stages, done };
}

/** The same, after Telegram has answered. */
async function answered(world: World = {}) {
  const { app, stages, done } = await asking(world);
  app.effects.answerProof("token");
  return { app, stages, done };
}

const tryAgain = async (app: App) => {
  app.dispatch({ type: "SETUP_RETRY" });
  const done = app.effects.setUp();
  await vi.waitFor(() => expect(mineOf(app.state(), "setup").proof).not.toBeNull());
  app.effects.answerProof("another token");
  await done;
};

describe("a phone number of the person's own", () => {
  it("is linked once Telegram has said that it is theirs", async () => {
    const { app, stages, done } = await asking();
    expect(app.sdk.startNumberProof).toHaveBeenCalledWith(
      expect.objectContaining({ directory: config.directory, owner: PASSKEY.address }),
    );
    expect(app.state().mine).toMatchObject({ proof: { clientId: "42", nonce: "nonce-1" } });

    app.effects.answerProof("token");
    await done;
    expect(app.sdk.claimProvenNumber).toHaveBeenCalledWith(
      expect.objectContaining({
        salt: PROOF_REQUEST.salt,
        idToken: "token",
        makeProof: expect.any(Function),
        directory: config.directory,
      }),
    );
    expect(app.sdk.claimDemoNumber).not.toHaveBeenCalled();
    expect(app.state().mine).toMatchObject({
      kind: "linked",
      claim: { number: REAL, source: "telegram", record: { attester: TELEGRAM } },
    });
    expect(stages).toEqual([
      "wallet",
      "money",
      "number",
      "proof",
      "linking",
      "approve",
      "linking",
      "linked",
    ]);
  });

  it("is linked for a day only to a wallet that is gone with the page", async () => {
    const days = async (how: "passkey" | "test") => {
      const app = setup();
      const done = start(app, how, "telegram");
      await vi.waitFor(() => expect(mineOf(app.state(), "setup").proof).not.toBeNull());
      app.effects.answerProof("token");
      await done;
      expect(app.state().mine).toMatchObject({ kind: "linked", claim: { wallet: { kind: how } } });
      return vi.mocked(app.sdk.claimProvenNumber).mock.calls[0]![0].days;
    };
    // Nobody could turn it off afterwards, and the person could not link it anew.
    expect(await days("test")).toBe(1);
    expect(await days("passkey")).toBeUndefined();
  });

  it("asks nobody whether that is possible here, and sends the number to nobody", async () => {
    const { app, done } = await answered();
    await done;
    expect(app.request).not.toHaveBeenCalled();
  });

  it("is on the screen while this device makes the proof", async () => {
    const proof = deferred<Uint8Array>();
    const { app, done } = await answered({ prover: { prove: () => proof.promise } });
    await vi.waitFor(() => expect(app.prover.prove).toHaveBeenCalledWith(PROOF_REQUEST));
    expect(app.state().mine).toMatchObject({ stage: "proof", number: REAL, proof: null });
    proof.resolve(new Uint8Array(4));
    await done;
    expect(app.state().mine.kind).toBe("linked");
  });

  it("keeps what could give the number away out of the state", async () => {
    const { app, stages, done } = await asking();
    const seen = watch(app.store, (state) => JSON.stringify(state));
    app.effects.answerProof("the-token");
    await done;
    expect(stages).toContain("linked");
    for (const state of [...seen, JSON.stringify(app.state())]) {
      expect(state).not.toContain("the-token");
      expect(state).not.toContain("salt");
    }
  });

  it("says when Telegram's answer was not good enough", async () => {
    const { app, done } = await answered({
      sdk: { claimProvenNumber: async () => ({ ok: false, error: "not_proven" }) },
    });
    await done;
    expect(setupAt(app.state())).toBe("not_proven");
  });

  it("gives way to a made-up one when the person says so, and stays with it", async () => {
    const { app, done } = await asking({
      sdk: { claimDemoNumber: async () => ({ ok: false, error: "unavailable" }) },
    });
    app.effects.answerProof(null);
    await done;
    expect(app.sdk.claimProvenNumber).not.toHaveBeenCalled();
    expect(app.prover.prove).not.toHaveBeenCalled();
    expect(setupAt(app.state())).toBe("unavailable");

    // They have said what they want. Trying again does not ask for Telegram once more.
    vi.mocked(app.sdk.claimDemoNumber).mockImplementation(setup().sdk.claimDemoNumber);
    app.dispatch({ type: "SETUP_RETRY" });
    await app.effects.setUp();
    expect(app.state().mine).toMatchObject({ claim: { number: OWN, source: "demo" } });
  });

  it("is not swapped for a made-up one behind the person's back", async () => {
    const app = setup({ sdk: { startNumberProof: () => null } });
    await start(app, "passkey", "telegram");
    expect(app.sdk.claimDemoNumber).not.toHaveBeenCalled();
    expect(setupAt(app.state())).toBe("unavailable");
  });

  it("drops an answer when nothing was asked", () => {
    const app = setup();
    expect(() => app.effects.answerProof("token")).not.toThrow();
    expect(app.state().mine).toEqual({ kind: "start" });
  });
});

/**
 * The way for somebody who only wants to see it: a login that signs with a key everybody knows,
 * for the practice numbers alone. Everything after the login is the real thing.
 */
describe("the practice login", () => {
  /** The app with a practice login, after the person has used it. */
  async function practised(world: World = {}) {
    const { app, stages, done } = await asking({ config: practising, ...world });
    app.effects.answerProof("pretend-token", "practice");
    return { app, stages, done };
  }

  it("has a question of its own, ready before anybody presses", async () => {
    // A window opens only inside the press, so nothing can be prepared at that moment.
    const { app } = await asking({ config: practising });
    expect(app.state().mine).toMatchObject({
      source: "telegram",
      proof: {
        clientId: "42",
        nonce: "nonce-1",
        practice: { clientId: "43", nonce: "nonce-2" },
      },
    });
    const { directory } = practising;
    const asked = vi.mocked(app.sdk.startNumberProof).mock.calls.map(([question]) => question);
    // Both for this wallet: an answer is worth nothing to any other one.
    for (const one of asked) expect(one).toMatchObject({ directory, owner: PASSKEY.address });
    expect(asked.map(({ practice = false }) => practice)).toEqual([false, true]);
  });

  /** Which numbers were looked up, and the one that the practice login is told to start with. */
  const suggested = (app: Awaited<ReturnType<typeof asking>>["app"]) => ({
    tried: vi.mocked(app.sdk.resolvePhone).mock.calls.map(([number]) => number),
    number: mineOf(app.state(), "setup").proof?.practice?.number,
  });

  it("starts with a number that nobody uses", async () => {
    const answers: ResolveResult[] = [
      found(),
      found(),
      { status: "none", path: "blind" },
      { status: "unavailable" },
    ];
    const { app } = await asking({
      config: practising,
      sdk: { resolvePhone: async () => answers.shift()! },
    });
    await vi.waitFor(() => expect(suggested(app).number).toBeDefined());
    const { tried, number } = suggested(app);
    expect(tried).toHaveLength(3);
    expect(tried.every(isPracticeNumber)).toBe(true);
    expect(number).toBe(tried.at(-1));

    // A link that has ended is nobody's any more.
    const ended = { status: "expired", path: "blind", expiredAt: iso(NOW) } as const;
    const other = await asking({ config: practising, sdk: { resolvePhone: async () => ended } });
    await vi.waitFor(() => expect(suggested(other.app).number).toBeDefined());
    expect(suggested(other.app).tried).toEqual([suggested(other.app).number]);
  });

  it("does without that when no number is free, or nobody can say", async () => {
    for (const [answer, tries] of [
      [found(), 4],
      [{ status: "rate_limited", retryAfter: 60 }, 1],
      [{ status: "unavailable" }, 1],
    ] satisfies Array<[ResolveResult, number]>) {
      const { app } = await asking({
        config: practising,
        sdk: { resolvePhone: async () => answer },
      });
      await vi.waitFor(() => expect(suggested(app).tried).toHaveLength(tries));
      await new Promise((later) => setTimeout(later));
      expect(suggested(app)).toMatchObject({ number: undefined });
      expect(suggested(app).tried).toHaveLength(tries);
    }
  });

  it("is not there where no practice contract is named", async () => {
    const { app } = await asking();
    expect(app.sdk.resolvePhone).not.toHaveBeenCalled();
    expect(mineOf(app.state(), "setup").proof?.practice).toBeNull();
    // An answer of it, wherever it comes from, links nothing.
    app.effects.answerProof("pretend-token", "practice");
    await vi.waitFor(() => expect(setupAt(app.state())).toBe("unavailable"));
    expect(app.sdk.claimProvenNumber).not.toHaveBeenCalled();
    expect(app.sdk.claimDemoNumber).not.toHaveBeenCalled();
  });

  it("goes the whole way of a real number, through the contract for practice numbers", async () => {
    const { app, stages, done } = await practised();
    await done;
    expect(app.sdk.claimProvenNumber).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        practice: true,
        idToken: "pretend-token",
        salt: PRACTICE_SALT,
        makeProof: expect.any(Function),
      }),
    );
    expect(app.prover.prove).toHaveBeenCalledTimes(1);
    expect(app.state().mine).toMatchObject({
      kind: "linked",
      claim: { number: PRACTISED, source: "practice", record: { attester: PRACTICE } },
    });
    expect(stages).toEqual([
      "wallet",
      "money",
      "number",
      "proof",
      "linking",
      "approve",
      "linking",
      "linked",
    ]);
    // Like a real one, it is told to no service of ours.
    expect(app.request).not.toHaveBeenCalled();
  });

  it("leaves Telegram's own way as it is", async () => {
    const { app, done } = await answered({ config: practising });
    await done;
    expect(app.sdk.claimProvenNumber).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ practice: false, idToken: "token", salt: PROOF_REQUEST.salt }),
    );
    expect(app.state().mine).toMatchObject({
      claim: { source: "telegram", record: { attester: TELEGRAM } },
    });
  });

  it("keeps what could give the number away out of the state", async () => {
    const { app, done } = await asking({ config: practising });
    const seen = watch(app.store, (state) => JSON.stringify(state));
    app.effects.answerProof("pretend-token", "practice");
    await done;
    for (const state of [...seen, JSON.stringify(app.state())]) {
      expect(state).not.toContain("pretend-token");
      expect(state).not.toContain("salt");
    }
  });

  it("is still the one that is meant when the person tries again", async () => {
    const { app, done } = await practised();
    vi.mocked(app.prover.prove).mockRejectedValueOnce(new Error("too little memory"));
    await done;
    expect(app.state().mine).toMatchObject({ source: "practice", error: { reason: "no_proof" } });
    app.dispatch({ type: "SETUP_RETRY" });
    const again = app.effects.setUp();
    await vi.waitFor(() => expect(mineOf(app.state(), "setup").proof).not.toBeNull());
    expect(mineOf(app.state(), "setup").source).toBe("practice");
    // What makes the proof is fetched for it as well.
    expect(app.loadProver).toHaveBeenCalledTimes(2);
    app.effects.answerProof("another token", "practice");
    await again;
    expect(app.state().mine).toMatchObject({ claim: { number: PRACTISED, source: "practice" } });
  });

  it("can be turned off, and only the app's own look-up is asked afterwards", async () => {
    const { app, done } = await practised({
      sdk: { resolvePhone: async () => ({ status: "none", path: "blind" }) },
    });
    await done;
    app.dispatch({ type: "UNLINK_REQUESTED" });
    await app.effects.unlink();
    expect(app.sdk.revokeDemoNumber).toHaveBeenCalledWith(
      expect.objectContaining({ attester: PRACTICE }),
    );
    expect(mineOf(app.state(), "unlinked").readers).toEqual([
      { id: "thisApp", status: "not-found" },
    ]);
    expect(app.request).not.toHaveBeenCalled();
  });
});

describe("what makes the proof", () => {
  it("is fetched as soon as the person has chosen their own number, and let go at the end", async () => {
    const { app, done } = await asking();
    // It is large, and has to be there when they come back from Telegram.
    expect(app.loadProver).toHaveBeenCalledTimes(1);
    expect(app.prover.prepare).toHaveBeenCalledTimes(1);
    expect(app.prover.close).not.toHaveBeenCalled();
    app.effects.answerProof("token");
    await done;
    await vi.waitFor(() => expect(app.prover.close).toHaveBeenCalled());
  });

  it("is not fetched for a made-up number", async () => {
    const app = setup();
    await start(app, "passkey", "demo");
    expect(app.loadProver).not.toHaveBeenCalled();
  });

  it("is let go at once when the person takes a made-up number", async () => {
    const claim = deferred<never>();
    const { app } = await asking({ sdk: { claimDemoNumber: () => claim.promise } });
    app.effects.answerProof(null);
    await vi.waitFor(() => expect(app.prover.close).toHaveBeenCalled());
  });

  it("says when this device cannot do it, and starts with Telegram again", async () => {
    const { app, done } = await answered();
    vi.mocked(app.prover.prove).mockRejectedValueOnce(new Error("too little memory"));
    await done;
    // The number that was not linked is not shown either.
    expect(app.state().mine).toMatchObject({ error: { reason: "no_proof" }, number: null });
    expect(app.sdk.claimDemoNumber).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(app.prover.close).toHaveBeenCalled());

    await tryAgain(app);
    // A second question for Telegram: the first one was used up.
    const asked = vi.mocked(app.sdk.startNumberProof).mock.calls.map(([question]) => question);
    expect(asked.filter(({ practice }) => !practice)).toHaveLength(2);
    expect(app.state().mine).toMatchObject({ kind: "linked", claim: { number: REAL } });
  });

  it("says so when Telegram's answer is too long, which no other device gets further with", async () => {
    // The package's own refusal, so that this breaks when its words change.
    const signed = `header.${"a".repeat(1786)}`;
    const prove: MakeProof = async (request) => {
      await proofInputs({ ...request, signed });
      return new Uint8Array(4);
    };
    const { app, done } = await answered({ prover: { prove } });
    await done;
    expect(signed).toHaveLength(1793);
    expect(app.state().mine).toMatchObject({ error: { reason: "name_too_long" }, number: null });
    await vi.waitFor(() => expect(app.prover.close).toHaveBeenCalled());

    // One letter fewer fits, and whatever else is wrong with it is this device's trouble.
    const { app: other, done: over } = await answered({
      prover: {
        prove: (request) =>
          proofInputs({ ...request, signed: signed.slice(1) }).then(() => new Uint8Array(4)),
      },
    });
    await over;
    expect(setupAt(other.state())).toBe("no_proof");
  });

  it("blames the connection, and not the device, when it did not arrive", async () => {
    const app = setup();
    app.loadProver.mockRejectedValueOnce(new Error("offline"));
    const done = start(app, "passkey", "telegram");
    await vi.waitFor(() => expect(mineOf(app.state(), "setup").proof).not.toBeNull());
    app.effects.answerProof("token");
    await done;
    expect(setupAt(app.state())).toBe("no_prover");

    // The same when its files break off later, in the words of packages/telegram-proof.
    const dropped = () => Promise.reject(new Error("The prover did not arrive. A file: 503."));
    const { app: later, done: over } = await answered({ prover: { prove: dropped } });
    await over;
    expect(setupAt(later.state())).toBe("no_prover");
  });

  it("can be stopped, and what it gives afterwards links nothing", async () => {
    const proof = deferred<Uint8Array>();
    const { app, done } = await answered({ prover: { prove: () => proof.promise } });
    await vi.waitFor(() => expect(app.prover.prove).toHaveBeenCalled());
    app.effects.stopChange();
    expect(setupAt(app.state())).toBe("stopped");
    await vi.waitFor(() => expect(app.prover.close).toHaveBeenCalled());

    const left = app.state();
    proof.resolve(new Uint8Array(4));
    await done;
    expect(app.state()).toBe(left);
    expect(app.passkeys.sign).not.toHaveBeenCalled();
  });

  it("is not started any more when the person stopped before it", async () => {
    const reading = deferred<null>();
    const { app, done } = await answered({
      sdk: {
        // The SDK reads the contract and the directory first, and asks for the proof then.
        claimProvenNumber: async (asked) => {
          await reading.promise;
          await asked.makeProof(PROOF_REQUEST).catch(() => undefined);
          return { ok: false, error: "no_proof" };
        },
      },
    });
    await vi.waitFor(() => expect(setupAt(app.state())).toBe("proof"));
    app.effects.stopChange();
    reading.resolve(null);
    await done;
    expect(app.prover.prove).not.toHaveBeenCalled();
    expect(setupAt(app.state())).toBe("stopped");
  });
});

describe("a wallet that has closed again in the meantime", () => {
  it("waits for a press, because a browser may ask for the passkey only then", async () => {
    const { app, stages, done } = await answered({ passkeys: { asks: () => true } });
    await vi.waitFor(() => expect(setupAt(app.state())).toBe("confirm"));
    expect(app.passkeys.unlock).not.toHaveBeenCalled();
    expect(app.passkeys.sign).not.toHaveBeenCalled();
    expect(await app.effects.confirmLink()).toBe(true);
    await done;
    expect(app.state().mine).toMatchObject({ kind: "linked", claim: { number: REAL } });
    expect(stages).toContain("confirm");
  });

  it("can be asked again when the person closed the prompt: the proof is still good", async () => {
    const { app, done } = await answered({ passkeys: { asks: () => true } });
    await vi.waitFor(() => expect(setupAt(app.state())).toBe("confirm"));
    vi.mocked(app.passkeys.unlock).mockResolvedValueOnce("cancelled");
    expect(await app.effects.confirmLink()).toBe(false);
    expect(setupAt(app.state())).toBe("confirm");
    expect(await app.effects.confirmLink()).toBe(true);
    await done;
    expect(app.state().mine.kind).toBe("linked");
    expect(app.prover.prove).toHaveBeenCalledTimes(1);
  });

  it("can be left there", async () => {
    const { app, done } = await answered({ passkeys: { asks: () => true } });
    await vi.waitFor(() => expect(setupAt(app.state())).toBe("confirm"));
    app.effects.stopChange();
    await done;
    expect(setupAt(app.state())).toBe("stopped");
    expect(app.passkeys.sign).not.toHaveBeenCalled();
    // A press that comes too late does nothing.
    expect(await app.effects.confirmLink()).toBe(true);
    expect(app.passkeys.unlock).not.toHaveBeenCalled();
  });

  it("is what a smart wallet always is", async () => {
    const { app, stages, done } = await answered({
      passkeys: { make: async () => ({ ok: true, value: SMART }), asks: () => true },
    });
    await vi.waitFor(() => expect(setupAt(app.state())).toBe("confirm"));
    await app.effects.confirmLink();
    await done;
    expect(app.state().mine).toMatchObject({ kind: "linked", claim: { wallet: SMART } });
    expect(stages.slice(-4)).toEqual(["linking", "approve", "linking", "linked"]);
  });

  it("is not asked for when somebody else's app or our test wallet approves", async () => {
    const app = setup({ passkeys: { asks: () => true } });
    const done = start(app, "test", "telegram");
    await vi.waitFor(() => expect(mineOf(app.state(), "setup").proof).not.toBeNull());
    app.effects.answerProof("token");
    await done;
    expect(app.state().mine.kind).toBe("linked");
  });
});

describe("whose word counts for it later", () => {
  /** The app with the person's own number linked to the wallet made here. */
  async function linked(world: World = {}) {
    const { app, done } = await answered(world);
    await done;
    expect(app.state().mine.kind).toBe("linked");
    return app;
  }
  const lost = { ok: false, error: "timeout", hash: "e".repeat(64) } as const;

  it("is said when the number moves and when it is turned off", async () => {
    const app = await linked();
    app.dispatch({ type: "MOVE_REQUESTED", to: null });
    await app.effects.move("test");
    expect(app.sdk.moveNumber).toHaveBeenCalledWith(
      expect.objectContaining({ attester: TELEGRAM }),
    );

    const other = await linked();
    other.dispatch({ type: "UNLINK_REQUESTED" });
    await other.effects.unlink();
    expect(other.sdk.revokeDemoNumber).toHaveBeenCalledWith(
      expect.objectContaining({ attester: TELEGRAM }),
    );
    expect(other.state().mine.kind).toBe("unlinked");
  });

  it("is asked when nobody could say how a change ended", async () => {
    const gone: DirectoryRead = { status: "none" };
    const app = await linked({
      sdk: { revokeDemoNumber: async () => lost, readDirectory: async () => gone },
    });
    app.dispatch({ type: "UNLINK_REQUESTED" });
    await app.effects.unlink();
    expect(app.sdk.readDirectory).toHaveBeenCalledWith("c".repeat(64), ownPlace());
    expect(app.state().mine.kind).toBe("unlinked");

    const here = linkedTo(PASSKEY.address);
    const moving = await linked({
      sdk: { moveNumber: async () => lost, readDirectory: async () => here },
    });
    moving.dispatch({ type: "MOVE_REQUESTED", to: null });
    await moving.effects.move("test");
    expect(moving.sdk.readDirectory).toHaveBeenCalledWith("c".repeat(64), ownPlace());
  });

  it("is never our own services', also after the number was turned off", async () => {
    const app = await linked({
      sdk: { resolvePhone: async () => ({ status: "none", path: "blind" }) },
    });
    app.dispatch({ type: "UNLINK_REQUESTED" });
    await app.effects.unlink();
    // One reader, on the way that does not tell anybody the number.
    expect(mineOf(app.state(), "unlinked").readers).toEqual([
      { id: "thisApp", status: "not-found" },
    ]);
    expect(app.sdk.resolvePhone).toHaveBeenCalledWith(
      REAL,
      expect.objectContaining({ pepperUrl: config.pepperUrl, directory: config.directory }),
    );
    expect(app.request).not.toHaveBeenCalled();
  });
});
