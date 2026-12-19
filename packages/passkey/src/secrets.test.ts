/**
 * Every copy of a secret that this package makes is overwritten when it is done with it. The
 * package hands none of them out, so these tests look over its shoulder: they note each seed
 * that is worked out or signed with, and each copy of a passkey's answer, and then look at the
 * very same bytes. Take one `wipe` out of the package and one of them fails.
 */
import {
  Account,
  Asset,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as ceremonyModule from "./ceremony";
import type * as deriveModule from "./derive";
import { PasskeyError } from "./errors";
import { FakeAuthenticator, type Behaviour } from "./fake-authenticator";
import { FakeChain } from "./fake-chain";
import { createSmartWallet, openEitherWallet } from "./smart";
import { createPasskeyWallet, openPasskeyWallet } from "./wallet";

/** The very arrays the package worked with: seeds, and its copies of what a passkey answered. */
const seen = vi.hoisted(() => ({ seeds: [] as Uint8Array[], answers: [] as Uint8Array[] }));

vi.mock("./derive", async (original) => {
  const real = await original<typeof deriveModule>();
  return {
    ...real,
    deriveKeys: async (prf: Parameters<typeof real.deriveKeys>[0]) => {
      const keys = await real.deriveKeys(prf);
      seen.seeds.push(keys.seed);
      return keys;
    },
    signDigest: (digest: Uint8Array, seed: Uint8Array) => {
      seen.seeds.push(seed);
      return real.signDigest(digest, seed);
    },
  };
});

vi.mock("./ceremony", async (original) => {
  const real = await original<typeof ceremonyModule>();
  const noted = <T extends { prf: Uint8Array | null }>(answer: T): T => {
    if (answer.prf) seen.answers.push(answer.prf);
    return answer;
  };
  return {
    ...real,
    makePasskey: async (options: Parameters<typeof real.makePasskey>[0]) =>
      noted(await real.makePasskey(options)),
    askPasskey: async (options: Parameters<typeof real.askPasskey>[0]) =>
      noted(await real.askPasskey(options)),
  };
});

let device: FakeAuthenticator;

function onDevice(behaviour: Partial<Behaviour> = {}): void {
  device = new FakeAuthenticator(behaviour);
  vi.stubGlobal("navigator", { credentials: device.credentials });
  vi.stubGlobal("PublicKeyCredential", device.PublicKeyCredential);
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("location", { hostname: "app.example", origin: "https://app.example" });
}

beforeEach(() => {
  seen.seeds.length = 0;
  seen.answers.length = 0;
  onDevice();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const NAME = "Example wallet";
const make = (options: object = {}) => createPasskeyWallet({ name: NAME, ...options });

const blank = (bytes: Uint8Array) => bytes.every((byte) => byte === 0);
/** Every seed the package has had so far is overwritten. There has to have been one. */
function expectNoSeedLeft(): void {
  expect(seen.seeds.length).toBeGreaterThan(0);
  expect(seen.seeds.map(blank)).toEqual(seen.seeds.map(() => true));
}
/** The same for its copies of what the passkey answered. */
function expectNoAnswerLeft(): void {
  expect(seen.answers.length).toBeGreaterThan(0);
  expect(seen.answers.map(blank)).toEqual(seen.answers.map(() => true));
}

function payment(from: string) {
  return new TransactionBuilder(new Account(from, "7"), {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(
      Operation.payment({
        destination: Keypair.random().publicKey(),
        asset: Asset.native(),
        amount: "1",
      }),
    )
    .setTimeout(60)
    .build();
}

async function failure(call: Promise<unknown>): Promise<PasskeyError> {
  const error = await call.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(PasskeyError);
  return error as PasskeyError;
}

describe("the seed of the account", () => {
  it("is gone as soon as the wallet is made, when no session was asked for", async () => {
    await make();
    expectNoSeedLeft();
    await openPasskeyWallet();
    expect(seen.seeds).toHaveLength(2);
    expectNoSeedLeft();
  });

  it("is there for one signature and gone after it", async () => {
    const wallet = await make();
    const tx = payment(wallet.address);
    await wallet.sign(tx);
    expect(tx.signatures).toHaveLength(1);
    // Worked out when the wallet was made and again for the signature, and signed with once.
    expect(seen.seeds).toHaveLength(3);
    expectNoSeedLeft();
  });

  it("stays for a session and is gone when that ends, however it ends", async () => {
    const page = new EventTarget();
    vi.stubGlobal("addEventListener", page.addEventListener.bind(page));
    vi.stubGlobal("removeEventListener", page.removeEventListener.bind(page));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const ends: Record<string, (wallet: Awaited<ReturnType<typeof make>>) => unknown> = {
      "its time": () => vi.advanceTimersByTime(1_000),
      "session(0)": (wallet) => wallet.session(0),
      "forget()": (wallet) => wallet.forget(),
      "the page is put away": () => page.dispatchEvent(new Event("pagehide")),
    };
    for (const [how, end] of Object.entries(ends)) {
      seen.seeds.length = 0;
      const wallet = await make({ sessionMs: 1_000 });
      await wallet.sign(payment(wallet.address));
      // While it runs the seed is kept: that is what a session is.
      expect(
        seen.seeds.some((seed) => !blank(seed)),
        how,
      ).toBe(true);
      await end(wallet);
      expect(seen.seeds.map(blank), how).toEqual(seen.seeds.map(() => true));
    }
  });

  it("is gone after a session that was made longer, the copy included", async () => {
    const wallet = await make({ sessionMs: 60_000 });
    // A longer session keeps a copy of its own. Signing with it shows the test which one.
    await wallet.session(120_000);
    await wallet.sign(payment(wallet.address));
    expect(new Set(seen.seeds).size).toBe(2);
    wallet.forget();
    expectNoSeedLeft();

    // And one that is started later, with a prompt of its own.
    await wallet.session(60_000);
    await wallet.sign(payment(wallet.address));
    await wallet.session(0);
    expectNoSeedLeft();
  });

  it("is gone after local data was opened with a new prompt", async () => {
    const wallet = await make();
    const blob = await wallet.seal("text");
    wallet.forget();
    seen.seeds.length = 0;
    expect(await wallet.unseal(blob)).toBe("text");
    expect(seen.seeds).toHaveLength(1);
    expectNoSeedLeft();
  });

  it("never signs for another account, and keeps nothing of what the passkey gave instead", async () => {
    const wallet = await make();
    // The passkey answers with another secret than the one this wallet was made from.
    device.behaviour.changesItsMind = true;
    const tx = payment(wallet.address);
    expect((await failure(wallet.sign(tx))).reason).toBe("not_found");
    expect(tx.signatures).toHaveLength(0);
    expect(await failure(wallet.session(1_000))).toMatchObject({ reason: "not_found" });
    // Nothing was signed with, so every seed here was only worked out.
    expect(seen.seeds).toHaveLength(3);
    expectNoSeedLeft();
  });
});

describe("what the passkey answered", () => {
  it("is overwritten in the package's own copies once a wallet is made or opened", async () => {
    const wallet = await make({ sessionMs: 60_000 });
    // One copy from the making and one from the check after it.
    expect(seen.answers).toHaveLength(2);
    expectNoAnswerLeft();
    wallet.forget();
    await wallet.sign(payment(wallet.address));
    await openPasskeyWallet();
    expect(seen.answers).toHaveLength(4);
    expectNoAnswerLeft();
  });

  it("is overwritten when no wallet comes of it, because the passkey changed its answer", async () => {
    onDevice({ changesItsMind: true });
    expect((await failure(make())).reason).toBe("no_prf");
    expect(seen.answers).toHaveLength(2);
    expectNoAnswerLeft();
    // No key was worked out from either answer.
    expect(seen.seeds).toEqual([]);
  });

  it("is overwritten when the passkey gave a secret at first and none when it was asked", async () => {
    onDevice({ prfWhenAsked: false });
    expect((await failure(make({ orSmart: true }))).reason).toBe("no_prf");
    expect(seen.answers).toHaveLength(1);
    expectNoAnswerLeft();
  });
});

describe("a passkey that has a smart wallet and gives a secret here", () => {
  it("leaves no seed behind when its smart wallet is opened", async () => {
    const chain = new FakeChain();
    vi.stubGlobal("fetch", chain.fetch);
    onDevice({ prfAtCreation: false, prfWhenAsked: false });
    const smart = await createSmartWallet({ name: NAME, send: chain.run });
    // The passkey was copied to a device of which the browser can do more.
    device.behaviour = { ...device.behaviour, prfWhenAsked: true };

    const opened = await openEitherWallet({ sessionMs: 60_000 });
    expect(opened.address).toBe(smart.address);
    // The ordinary account was worked out on the way, with a session. Nothing is left of it.
    expect(seen.seeds).toHaveLength(1);
    expectNoSeedLeft();
    expectNoAnswerLeft();
  });
});
