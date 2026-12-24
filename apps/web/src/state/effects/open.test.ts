import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Note } from "../device";
import { createInitialState, type State } from "../machine";
import {
  FRIEND,
  NOW,
  OWN,
  PASSKEY,
  PRACTICE,
  PRACTISED,
  REAL,
  TELEGRAM,
  addressOf,
  config,
  deferred,
  found,
  iso,
  linkedTo,
  ownPlace,
  practising,
  run,
  setup,
  start,
  type App,
  type World,
} from "../test-kit";
import { clearGuestKeys } from "../wallets/key-vault";

beforeEach(clearGuestKeys);

const IDENTIFIER = "e".repeat(64);
const OFFLINE = { ok: false, error: "unavailable" } as const;
const friend = { mark: 3, owner: addressOf("stranger") };
const note = (over: Partial<Note> = {}): Note => ({
  number: { e164: FRIEND, identifier: IDENTIFIER, source: "demo" },
  people: { [IDENTIFIER]: friend },
  ...over,
});

/** Somebody who made a wallet here comes back; the wallet remembers `remembered`. */
function comeBack(world: World = {}, remembered = note()) {
  const app = setup({
    state: run(createInitialState(), { type: "SAVED_WALLET_FOUND" }),
    ...world,
    passkeys: {
      open: async () => ({ ok: true, value: { address: PASSKEY.address, note: remembered } }),
      ...world.passkeys,
    },
  });
  const open = async () => {
    app.dispatch({ type: "OPEN_REQUESTED" });
    await app.effects.open();
  };
  return { app, open };
}

const isThere = (state: State) => state.wallets.passkey?.address === PASSKEY.address;

describe("opening the wallet that was made here", () => {
  it("reads its number back from Stellar, not from the note", async () => {
    const { app, open } = comeBack({
      sdk: { readDirectory: async () => linkedTo(PASSKEY.address, { mark: 9 }) },
    });
    await open();
    expect(app.sdk.readDirectory).toHaveBeenCalledWith(IDENTIFIER, config.directory);
    expect(app.state().mine).toMatchObject({
      kind: "linked",
      claim: {
        number: FRIEND,
        source: "demo",
        wallet: PASSKEY,
        record: { mark: 9, owner: PASSKEY.address, identifier: IDENTIFIER },
      },
    });
    expect(app.state().wallets.source).toBe("passkey");
    // Nothing happened just now, so nothing is listed, and nothing new was made or asked for.
    expect(app.state().activity).toEqual([]);
    expect(app.sdk.claimDemoNumber).not.toHaveBeenCalled();
    expect(app.sdk.prepareTestDollars).not.toHaveBeenCalled();
    expect(app.sdk.resolvePhone).not.toHaveBeenCalled();
  });

  it("reads a number of the person's own by the word that counts for it today", async () => {
    const number = { e164: REAL, identifier: IDENTIFIER, source: "telegram" } as const;
    const theirs = comeBack(
      {
        sdk: {
          readDirectory: async () => ({ ...linkedTo(PASSKEY.address), attester: TELEGRAM }),
        },
      },
      note({ number }),
    );
    await theirs.open();
    expect(theirs.app.sdk.readDirectory).toHaveBeenCalledExactlyOnceWith(IDENTIFIER, ownPlace());
    expect(theirs.app.state().mine).toMatchObject({
      kind: "linked",
      claim: { number: REAL, source: "telegram", record: { attester: TELEGRAM } },
    });
  });

  it("reads a practice number by the contract that counts for those alone", async () => {
    const number = { e164: PRACTISED, identifier: IDENTIFIER, source: "practice" } as const;
    const place = { ...practising.directory!, attester: PRACTICE };
    const { app, open } = comeBack(
      {
        config: practising,
        sdk: {
          readDirectory: async () => ({ ...linkedTo(PASSKEY.address), attester: PRACTICE }),
        },
      },
      note({ number }),
    );
    await open();
    expect(app.sdk.readDirectory).toHaveBeenCalledExactlyOnceWith(IDENTIFIER, place);
    expect(app.state().mine).toMatchObject({
      kind: "linked",
      claim: { number: PRACTISED, source: "practice", record: { attester: PRACTICE } },
    });
  });

  it("shows the wallet without a number that only we have vouched for", async () => {
    // From the time before Telegram's signature was checked on Stellar: the record is still
    // there under our own word, and nobody is paid by it any more.
    const { app, open } = comeBack(
      {
        sdk: {
          readDirectory: async (_identifier, { attester }) =>
            attester === config.directory.attester ? linkedTo(PASSKEY.address) : { status: "none" },
        },
      },
      note({ number: { e164: REAL, identifier: IDENTIFIER, source: "telegram" } }),
    );
    await open();
    expect(app.state().mine).toEqual({ kind: "start" });
    expect(isThere(app.state())).toBe(true);
  });

  it("remembers who was paid before", async () => {
    const { app, open } = comeBack();
    await open();
    expect(app.state().people).toEqual({ [IDENTIFIER]: friend });
  });

  it("is ready for a new number when the old one leads nowhere, or to somebody else", async () => {
    for (const read of [
      { status: "none" } as const,
      { status: "expired", expiredAt: NOW / 1000 } as const,
      linkedTo(addressOf("stranger")),
    ]) {
      const { app, open } = comeBack({ sdk: { readDirectory: async () => read } });
      await open();
      expect(app.state().mine).toEqual({ kind: "start" });
      expect(isThere(app.state())).toBe(true);

      app.dispatch({ type: "SETUP_STARTED", how: "passkey" });
      await app.effects.setUp();
      expect(app.state().mine).toMatchObject({ kind: "linked", claim: { number: OWN } });
      expect(app.passkeys.make).not.toHaveBeenCalled();
    }
  });

  it("gives a made-up number back after its end, while nobody else has it", async () => {
    // Payments that repeat wait for that number, in that wallet. Another one would not help them.
    const ended = { readDirectory: async () => ({ status: "expired", expiredAt: 1 }) as const };
    const numbers = (app: App) =>
      vi.mocked(app.sdk.claimDemoNumber).mock.calls.map(([{ number }]) => number);
    const begin = async (app: App) => {
      app.dispatch({ type: "SETUP_STARTED", how: "passkey" });
      await app.effects.setUp();
    };

    const back = comeBack({ sdk: ended });
    await back.open();
    vi.mocked(back.app.sdk.claimDemoNumber).mockResolvedValueOnce(OFFLINE);
    await begin(back.app);
    back.app.dispatch({ type: "SETUP_RETRY" });
    await back.app.effects.setUp();
    expect(numbers(back.app)).toEqual([FRIEND, FRIEND]);
    expect(back.app.state().mine.kind).toBe("linked");

    // Somebody else has it by now: then any other one will do, and it is asked for once only.
    const late = comeBack({ sdk: ended });
    await late.open();
    vi.mocked(late.app.sdk.claimDemoNumber)
      .mockResolvedValueOnce({ ok: false, error: "taken" })
      .mockResolvedValueOnce(OFFLINE);
    await begin(late.app);
    late.app.dispatch({ type: "SETUP_RETRY" });
    await late.app.effects.setUp();
    expect(numbers(late.app)).toEqual([FRIEND, undefined, undefined]);
    expect(late.app.state().mine).toMatchObject({ kind: "linked", claim: { number: OWN } });
  });

  it("asks Stellar nothing when it never had a number", async () => {
    const { app, open } = comeBack({}, note({ number: null, people: {} }));
    await open();
    expect(app.sdk.readDirectory).not.toHaveBeenCalled();
    expect(app.state().mine).toEqual({ kind: "start" });
    expect(isThere(app.state())).toBe(true);
  });

  it("does not call the number gone when Stellar cannot be asked", async () => {
    const { app, open } = comeBack();
    vi.mocked(app.sdk.readDirectory).mockResolvedValueOnce({ status: "unavailable" });
    await open();
    expect(app.state().mine).toEqual({
      kind: "locked",
      known: true,
      opening: false,
      error: "failed",
    });
    vi.mocked(app.sdk.readDirectory).mockRejectedValueOnce(new Error("offline"));
    await open();
    expect(app.state().mine).toMatchObject({ kind: "locked", error: "failed" });

    vi.mocked(app.sdk.readDirectory).mockResolvedValueOnce(linkedTo(PASSKEY.address));
    await open();
    expect(app.state().mine).toMatchObject({ kind: "linked", claim: { number: FRIEND } });
  });

  it("stays locked when the passkey does not open it, and says why", async () => {
    for (const reason of ["cancelled", "unsupported", "not_found", "failed"] as const) {
      const { app, open } = comeBack({ passkeys: { open: async () => ({ ok: false, reason }) } });
      await open();
      expect(app.state().mine).toEqual({
        kind: "locked",
        known: true,
        opening: false,
        error: reason,
      });
      expect(isThere(app.state())).toBe(false);
    }
  });

  it("asks for the passkey once, however often the button is pressed", async () => {
    const { app } = comeBack();
    app.dispatch({ type: "OPEN_REQUESTED" });
    await Promise.all([app.effects.open(), app.effects.open()]);
    expect(app.passkeys.open).toHaveBeenCalledTimes(1);
  });
});

describe("starting without it", () => {
  it("asks for nothing and leaves the wallet where it is", async () => {
    const { app } = comeBack();
    app.dispatch({ type: "OPEN_SKIPPED" });
    await app.effects.open();
    expect(app.passkeys.open).not.toHaveBeenCalled();
    expect(app.state().mine).toEqual({ kind: "start" });
    expect(isThere(app.state())).toBe(false);

    app.dispatch({ type: "SETUP_STARTED", how: "test" });
    await app.effects.setUp();
    expect(app.state().mine).toMatchObject({ kind: "linked", claim: { wallet: { kind: "test" } } });
  });

  it("is not possible in the middle of opening", async () => {
    const answer = deferred<Awaited<ReturnType<typeof linkedTo>>>();
    const { app, open } = comeBack({ sdk: { readDirectory: () => answer.promise } });
    const done = open();
    await vi.waitFor(() => expect(app.sdk.readDirectory).toHaveBeenCalled());
    app.dispatch({ type: "OPEN_SKIPPED" });
    expect(app.state().mine.kind).toBe("locked");
    answer.resolve(linkedTo(PASSKEY.address, { expiresAt: NOW / 1000 + 60 }));
    await done;
    expect(app.state().mine).toMatchObject({
      kind: "linked",
      claim: { record: { expiresAt: iso(NOW + 60_000) } },
    });
  });
});

describe("opening a wallet on a device that does not know of it", () => {
  /** The passkey is there, as on another device of the same person, and nothing else is. */
  function elsewhere(world: World = {}) {
    const app = setup({
      ...world,
      passkeys: {
        open: async () => ({ ok: true, value: { address: PASSKEY.address, note: null } }),
        ...world.passkeys,
      },
    });
    const open = async () => {
      app.dispatch({ type: "OPEN_REQUESTED", pick: true });
      await app.effects.open();
    };
    const type = async (number: string) => {
      app.dispatch({ type: "RECALL_REQUESTED" });
      await app.effects.recall(number);
    };
    return { app, open, type };
  }

  it("lets the person pick, and then asks which number is theirs", async () => {
    const { app, open } = elsewhere();
    await open();
    expect(app.passkeys.open).toHaveBeenCalledWith({ pick: true });
    expect(app.state().mine).toEqual({ kind: "recall", checking: false, error: null });
    expect(isThere(app.state())).toBe(true);
    // Nobody knows yet what it could be asked about.
    expect(app.sdk.readDirectory).not.toHaveBeenCalled();
  });

  it("asks for the passkey it knows, when it knows one", async () => {
    const { app, open } = comeBack();
    await open();
    expect(app.passkeys.open).toHaveBeenCalledWith({ pick: false });
  });

  it("takes a number only when Stellar says that it leads to this wallet", async () => {
    const answers = {
      elsewhere: [
        found({ owner: addressOf("stranger") }),
        { status: "none", path: "blind" },
        { status: "expired", path: "blind", expiredAt: iso(NOW) },
        { status: "conflict", path: "blind" },
        { status: "invalid", path: "blind" },
      ],
      failed: [{ status: "unavailable" }, { status: "rate_limited", retryAfter: 9 }],
    } as const;
    for (const [reason, results] of Object.entries(answers)) {
      for (const result of results) {
        const { app, open, type } = elsewhere({ sdk: { resolvePhone: async () => result } });
        await open();
        await type(OWN);
        expect(app.state().mine, result.status).toEqual({
          kind: "recall",
          checking: false,
          error: reason,
        });
        expect(app.passkeys.remember).not.toHaveBeenCalled();
      }
    }
  });

  it("brings the number back, and remembers it on this device from now on", async () => {
    const { app, open, type } = elsewhere({
      sdk: { resolvePhone: async (number) => found({ owner: PASSKEY.address, mark: 9 }, number) },
    });
    await open();
    await type(FRIEND);
    expect(app.state().mine).toMatchObject({
      kind: "linked",
      claim: { number: FRIEND, source: "demo", wallet: PASSKEY, record: { mark: 9 } },
    });
    expect(app.state().activity).toEqual([]);
    expect(app.passkeys.remember).toHaveBeenCalledWith({
      number: { e164: FRIEND, identifier: "c".repeat(64), source: "demo" },
      people: {},
    });
  });

  it("knows from the number which login was behind it", async () => {
    const named = [
      [REAL, "telegram", {}],
      [PRACTISED, "practice", { config: practising }],
      [FRIEND, "demo", { config: practising }],
    ] as const;
    for (const [number, source, world] of named) {
      const { app, open, type } = elsewhere({
        ...world,
        sdk: { resolvePhone: async (typed) => found({ owner: PASSKEY.address }, typed) },
      });
      await open();
      await type(number);
      expect(app.state().mine, number).toMatchObject({ kind: "linked", claim: { number, source } });
      expect(app.passkeys.remember).toHaveBeenCalledWith(
        expect.objectContaining({ number: expect.objectContaining({ e164: number, source }) }),
      );
    }
  });

  it("does not take it for theirs when the network drops", async () => {
    const { app, open, type } = elsewhere({
      sdk: { resolvePhone: () => Promise.reject(new Error("offline")) },
    });
    await open();
    await type(OWN);
    expect(app.state().mine).toMatchObject({ kind: "recall", error: "failed" });
  });

  it("gives the same wallet a new number when nobody remembers the old one", async () => {
    const { app, open } = elsewhere();
    await open();
    await start(app, "passkey");
    expect(app.state().mine).toMatchObject({
      kind: "linked",
      claim: { number: OWN, wallet: PASSKEY },
    });
    expect(app.passkeys.make).not.toHaveBeenCalled();
  });
});
