import type { RevokeResult } from "@mergenpay/sdk";
import { Keypair, Networks } from "@stellar/stellar-sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { State } from "../machine";
import {
  NOW,
  OWN,
  PASSKEY,
  THEIRS,
  addressOf,
  claimBy,
  config,
  deferred,
  demoPlace,
  endedFor,
  hashOf,
  iso,
  keys,
  linkedState,
  linkedTo,
  mineOf,
  setup,
  signedBy,
  txHref,
  watch,
  type World,
} from "../test-kit";
import { setGuestKeys } from "../wallets/key-vault";
import type { Wallet } from "../wallets/types";

beforeEach(() => setGuestKeys(keys));

const IDENTIFIER = "c".repeat(64);

/** The app with a number that leads to `wallet`, and the press that turns it off. */
function linked(world: World = {}, wallet: Wallet = { kind: "test" }) {
  const app = setup({
    ...world,
    state: linkedState(wallet),
    sdk: { resolvePhone: async () => ({ status: "none", path: "server" }), ...world.sdk },
  });
  const turnOff = async () => {
    app.dispatch({ type: "UNLINK_REQUESTED" });
    await app.effects.unlink();
  };
  return { app, turnOff };
}

const problemOf = (state: State) => mineOf(state, "linked").problem;

describe("turning a number off", () => {
  it("is the owner's own transaction, and needs nobody else", async () => {
    const { app, turnOff } = linked();
    await turnOff();
    const [call] = vi.mocked(app.sdk.revokeDemoNumber).mock.calls[0]!;
    expect(call).toMatchObject({ identifier: IDENTIFIER, directory: config.directory });
    expect(call.owner).toBe(keys.owner);
    expect(app.state().mine).toMatchObject({ kind: "unlinked", claim: claimBy({ kind: "test" }) });
    expect(app.state().guide.done.unlink).toBe(true);
    expect(app.state().activity[0]).toMatchObject({ kind: "unlinked", href: txHref(hashOf("4")) });
  });

  it("asks the wallet that holds it, which then forgets the number", async () => {
    const { app, turnOff } = linked({}, PASSKEY);
    const stages = watch(app.store, ({ mine }) => ("stage" in mine ? mine.stage : mine.kind));
    await turnOff();
    expect(stages).toEqual(["linking", "approve", "linking", "unlinked"]);
    expect(app.passkeys.sign).toHaveBeenCalledTimes(1);
    expect(app.passkeys.remember).toHaveBeenLastCalledWith({ number: null, people: {} });
  });

  it("stays on when the wallet does not approve", async () => {
    const refused = linked({ passkeys: { sign: async () => "cancelled" } }, PASSKEY);
    await refused.turnOff();
    expect(problemOf(refused.app.state())).toEqual({ what: "unlink", reason: "cancelled" });

    const other = linked({ wallets: { sign: (_id, xdr) => signedBy(keys.stranger, xdr) } }, THEIRS);
    await other.turnOff();
    expect(problemOf(other.app.state())?.reason).toBe("other_account");

    const elsewhere = linked({ wallets: { network: async () => Networks.PUBLIC } }, THEIRS);
    await elsewhere.turnOff();
    expect(problemOf(elsewhere.app.state())?.reason).toBe("wrong_network");
    expect(elsewhere.app.sdk.revokeDemoNumber).not.toHaveBeenCalled();
  });

  it("drops an approval that comes after the person stopped waiting", async () => {
    const answer = deferred<string>();
    const { app, turnOff } = linked({ wallets: { sign: () => answer.promise } }, THEIRS);
    const done = turnOff();
    await vi.waitFor(() => expect(app.state().mine).toMatchObject({ stage: "approve" }));
    app.effects.stopChange();
    expect(problemOf(app.state())).toEqual({ what: "unlink", reason: "stopped" });
    const before = app.state();
    answer.resolve("too late");
    await done;
    expect(app.state()).toBe(before);
  });

  it("is not done twice at the same time", async () => {
    const { app } = linked();
    app.dispatch({ type: "UNLINK_REQUESTED" });
    await Promise.all([app.effects.unlink(), app.effects.unlink()]);
    expect(app.sdk.revokeDemoNumber).toHaveBeenCalledTimes(1);
  });

  it("works with a wallet that was never opened in this tab only when its key is here", async () => {
    setGuestKeys({ owner: null, payer: null } as unknown as typeof keys);
    const { app, turnOff } = linked();
    await turnOff();
    expect(problemOf(app.state())?.reason).toBe("failed");
    expect(app.sdk.revokeDemoNumber).not.toHaveBeenCalled();
  });
});

describe("when nobody could say how it ended", () => {
  const lost: RevokeResult = { ok: false, error: "timeout", hash: hashOf("e") };
  const after = async (revoke: RevokeResult, sdk: World["sdk"] = {}) => {
    const { app, turnOff } = linked({ sdk: { revokeDemoNumber: async () => revoke, ...sdk } });
    await turnOff();
    return app;
  };

  it("believes the directory: the record is gone, so it worked", async () => {
    const app = await after(lost);
    expect(app.sdk.readDirectory).toHaveBeenCalledWith(IDENTIFIER, demoPlace());
    expect(app.state().mine).toMatchObject({ kind: "unlinked", at: iso(NOW) });
    expect(app.state().activity[0]).toMatchObject({ href: txHref(hashOf("e")) });
  });

  it("is off as well when the link ended before the answer came", async () => {
    const app = await after(lost, { readDirectory: async () => endedFor(addressOf("owner")) });
    expect(app.state().mine.kind).toBe("unlinked");
  });

  it("believes the directory: the record is there, so it did not work", async () => {
    const app = await after(lost, { readDirectory: async () => linkedTo(addressOf("owner")) });
    expect(problemOf(app.state())?.reason).toBe("failed");
  });

  it("says that it does not know when the directory cannot be asked either", async () => {
    const silent = await after(lost, { readDirectory: async () => ({ status: "unavailable" }) });
    expect(problemOf(silent.state())?.reason).toBe("unknown");
    const offline = await after(lost, { readDirectory: () => Promise.reject(new Error("x")) });
    expect(problemOf(offline.state())?.reason).toBe("unknown");
  });

  it("is off when there was nothing left to turn off", async () => {
    const app = await after({ ok: false, error: "not_found" });
    expect(app.state().mine.kind).toBe("unlinked");
    expect(app.state().activity[0]).toMatchObject({ kind: "unlinked", href: null });
  });

  it("stays on after every other answer", async () => {
    const errors = ["not_owner", "bad_signature", "unavailable", "declined"] as const;
    const reasons: string[] = [];
    for (const error of errors) {
      const app = await after({ ok: false, error });
      reasons.push(problemOf(app.state())!.reason);
    }
    expect(reasons).toEqual(["failed", "failed", "failed", "failed"]);
    const thrown = linked({ sdk: { revokeDemoNumber: () => Promise.reject(new Error("x")) } });
    await thrown.turnOff();
    expect(problemOf(thrown.app.state())?.reason).toBe("failed");
  });
});

describe("the two checks after that", () => {
  const readers = (state: State) =>
    Object.fromEntries(mineOf(state, "unlinked").readers.map(({ id, status }) => [id, status]));

  it("ask the app's own look-up and the service other wallets use", async () => {
    const { app, turnOff } = linked();
    await turnOff();
    expect(readers(app.state())).toEqual({ thisApp: "not-found", walletLookup: "not-found" });
    expect(app.sdk.resolvePhone).toHaveBeenCalledWith(OWN, { attesterUrl: config.attesterUrl });
  });

  it("never put the number into an address", async () => {
    const { app, turnOff } = linked();
    await turnOff();
    const [url, init] = app.request.mock.calls[0]!;
    expect(url).toBe("/svc/wallets/address");
    expect(String(url)).not.toContain(OWN.slice(1));
    expect(init).toMatchObject({ method: "POST", cache: "no-store" });
    expect(JSON.parse(String(init?.body))).toEqual({ q: `${OWN}*sandbox.localhost`, type: "name" });
  });

  it("say what they really found", async () => {
    const answer = async (status: number, sdk: World["sdk"] = {}) => {
      const { app, turnOff } = linked({ sdk, fetch: async () => new Response("{}", { status }) });
      await turnOff();
      return readers(app.state());
    };
    const still = { resolvePhone: async () => ({ status: "expired", path: "server" }) as never };
    expect(await answer(200, still)).toEqual({ thisApp: "not-found", walletLookup: "found" });
    const broken = { resolvePhone: async () => ({ status: "unavailable" as const }) };
    expect(await answer(500, broken)).toEqual({ thisApp: "error", walletLookup: "error" });
    const offline = { resolvePhone: () => Promise.reject(new Error("offline")) };
    expect(await answer(404, offline)).toEqual({ thisApp: "error", walletLookup: "not-found" });
  });

  it("read the service's plain 'not linked', and the 404 that older hosts give", async () => {
    const answer = async (body: string, status: number) => {
      const { app, turnOff } = linked({ fetch: async () => new Response(body, { status }) });
      await turnOff();
      return readers(app.state()).walletLookup;
    };
    expect(await answer(JSON.stringify({ linked: false }), 200)).toBe("not-found");
    expect(await answer(JSON.stringify({ detail: "not found" }), 404)).toBe("not-found");
    const owner = Keypair.random().publicKey();
    const found = { stellar_address: `${OWN}*sandbox.localhost`, account_id: owner };
    expect(await answer(JSON.stringify(found), 200)).toBe("found");
  });

  it("are shown as running until they have answered", async () => {
    const answer = deferred<Response>();
    const { app, turnOff } = linked({ fetch: () => answer.promise });
    const done = turnOff();
    await vi.waitFor(() =>
      expect(readers(app.state())).toEqual({ thisApp: "not-found", walletLookup: "checking" }),
    );
    answer.resolve(new Response("{}", { status: 404 }));
    await done;
    expect(readers(app.state()).walletLookup).toBe("not-found");
  });

  it("do not hold up the next number while a slow service is still being asked", async () => {
    const answer = deferred<Response>();
    const { app, turnOff } = linked({ fetch: () => answer.promise });
    const done = turnOff();
    await vi.waitFor(() => expect(app.state().mine.kind).toBe("unlinked"));

    // "Get a new number", pressed right away.
    app.dispatch({ type: "SETUP_STARTED", how: "test" });
    await app.effects.setUp();
    expect(app.state().mine.kind).toBe("linked");

    answer.resolve(new Response("{}", { status: 404 }));
    await done;
    expect(app.state().mine.kind).toBe("linked");
  });
});
