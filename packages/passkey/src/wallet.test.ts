import {
  Account,
  Asset,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { utf8 } from "./bytes";
import { PRF_INPUT } from "./derive";
import { PasskeyError } from "./errors";
import { FakeAuthenticator, type Behaviour } from "./fake-authenticator";
import { MAX_SESSION_MS } from "./secret";
import { createPasskeyWallet, openPasskeyWallet } from "./wallet";

let device: FakeAuthenticator;

/** A fresh device with a provider that behaves in a certain way. */
function onDevice(behaviour: Partial<Behaviour> = {}): FakeAuthenticator {
  device = new FakeAuthenticator(behaviour);
  vi.stubGlobal("navigator", { credentials: device.credentials });
  vi.stubGlobal("PublicKeyCredential", device.PublicKeyCredential);
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("location", { hostname: "app.example" });
  return device;
}

beforeEach(() => void onDevice());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const make = (options: object = {}) => createPasskeyWallet({ name: "Example wallet", ...options });

/** The error a call ends in. Fails the test when it does not end in one of ours. */
async function failure(call: Promise<unknown>): Promise<PasskeyError> {
  const error = await call.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(PasskeyError);
  return error as PasskeyError;
}

function payment(from: string, networkPassphrase: string = Networks.TESTNET) {
  return new TransactionBuilder(new Account(from, "7"), { fee: "100", networkPassphrase })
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

const signedBy = (address: string, tx: ReturnType<typeof payment>) =>
  tx.signatures.map((s) => Keypair.fromPublicKey(address).verify(tx.hash(), s.signature.toBytes()));

describe("making a wallet", () => {
  it("makes a passkey and asks it once before the wallet is handed over", async () => {
    const steps: string[] = [];
    const wallet = await make({ onStep: (step: string) => steps.push(step) });
    expect(wallet.address).toMatch(/^G[A-Z2-7]{55}$/);
    expect(wallet.networkPassphrase).toBe(Networks.TESTNET);
    expect(device.prompts).toEqual(["create", "get"]);
    expect(steps).toEqual(["make", "check"]);
    expect(wallet.credentialId).toBe(device.passkeys[0]!.id);
  });

  it("asks for a passkey that needs the person and can be found without anything stored", async () => {
    await make({ rpId: "app.example", exclude: ["AAAA"] });
    const [request] = device.createRequests;
    expect(request!.authenticatorSelection).toMatchObject({
      residentKey: "required",
      userVerification: "required",
    });
    expect(request!.rp).toEqual({ id: "app.example", name: "Example wallet" });
    expect(request!.extensions!.prf!.eval!.first).toEqual(utf8(PRF_INPUT));
    expect(request!.excludeCredentials).toHaveLength(1);
    expect(device.getRequests[0]!.userVerification).toBe("required");
  });

  it("gives every passkey a random user id that says nothing about the person", async () => {
    await make();
    await make();
    const ids = device.createRequests.map((r) => String(new Uint8Array(r.user.id as ArrayBuffer)));
    expect(new Set(ids).size).toBe(2);
    expect((device.createRequests[0]!.user.id as Uint8Array).byteLength).toBe(32);
    expect(device.createRequests[0]!.user.name).toBe("Example wallet");
  });

  it("works with providers that give the secret only when asked", async () => {
    onDevice({ prfAtCreation: false });
    expect((await make()).address).toMatch(/^G/);
  });

  it("refuses a provider that never gives a secret, and takes the useless passkey away", async () => {
    onDevice({ prfAtCreation: false, prfWhenAsked: false });
    const error = await failure(make());
    expect(error.reason).toBe("no_prf");
    expect([error.credentialId, error.passkey]).toEqual([null, null]);
    expect(device.discarded).toEqual([device.passkeys[0]!.id]);
  });

  it("refuses a provider that answers differently the second time", async () => {
    onDevice({ changesItsMind: true });
    expect((await failure(make())).reason).toBe("no_prf");
  });

  it("hands over nothing when the provider makes a passkey and then refuses to use it", async () => {
    onDevice({ refusesWhenAsked: true });
    const error = await failure(make());
    expect(error.reason).toBe("blocked");
    // The app can try this one again instead of making a second.
    expect(error.credentialId).toBe(device.passkeys[0]!.id);
    expect(device.discarded).toEqual([]);
  });

  it("can be finished later when the person closes the second prompt", async () => {
    const error = await failure(
      make({
        onStep: (step: string) => {
          device.behaviour.closes = step === "check";
        },
      }),
    );
    device.behaviour.closes = false;
    const wallet = await openPasskeyWallet({ credentialId: error.credentialId! });
    expect(wallet.credentialId).toBe(device.passkeys[0]!.id);
    expect(device.passkeys).toHaveLength(1);
  });

  it("says so when one of the known passkeys is on the device already", async () => {
    const { credentialId } = await make();
    expect((await failure(make({ exclude: [credentialId] }))).reason).toBe("exists");
  });
});

describe("coming back", () => {
  it("opens the same wallet with nothing stored", async () => {
    const before = await make();
    const after = await openPasskeyWallet();
    expect(after.address).toBe(before.address);
    expect(after.credentialId).toBe(before.credentialId);
    expect(device.getRequests.at(-1)!.allowCredentials).toEqual([]);
  });

  it("opens the named passkey when the app remembers which one", async () => {
    const first = await make();
    const second = await make();
    expect(first.address).not.toBe(second.address);
    expect((await openPasskeyWallet({ credentialId: first.credentialId })).address).toBe(
      first.address,
    );
  });

  it("says so when the passkey gives no secret", async () => {
    await make();
    device.behaviour.prfWhenAsked = false;
    expect((await failure(openPasskeyWallet())).reason).toBe("no_prf");
  });
});

describe("signing", () => {
  it("asks for the passkey each time and adds one valid signature", async () => {
    const wallet = await make();
    const tx = payment(wallet.address);
    expect(await wallet.sign(tx)).toBe(tx);
    expect(signedBy(wallet.address, tx)).toEqual([true]);
    await wallet.sign(payment(wallet.address));
    expect(device.prompts).toEqual(["create", "get", "get", "get"]);
    expect(device.getRequests.at(-1)!.allowCredentials).toHaveLength(1);
  });

  it("refuses a transaction for another network before it asks anybody", async () => {
    const wallet = await make();
    await expect(wallet.sign(payment(wallet.address, Networks.PUBLIC))).rejects.toThrow(
      /another network/,
    );
    expect(device.prompts).toHaveLength(2);
  });

  it("signs for the network it was made for", async () => {
    const wallet = await make({ networkPassphrase: Networks.FUTURENET });
    const tx = await wallet.sign(payment(wallet.address, Networks.FUTURENET));
    expect(signedBy(wallet.address, tx)).toEqual([true]);
    await expect(wallet.sign(payment(wallet.address))).rejects.toThrow(/another network/);
  });

  it("signs the fee wrapper of a transaction too", async () => {
    const wallet = await make();
    const inner = payment(Keypair.random().publicKey());
    const wrapped = TransactionBuilder.buildFeeBumpTransaction(
      wallet.address,
      "1000",
      inner,
      Networks.TESTNET,
    );
    await wallet.sign(wrapped);
    expect(
      Keypair.fromPublicKey(wallet.address).verify(
        wrapped.hash(),
        wrapped.signatures[0]!.signature.toBytes(),
      ),
    ).toBe(true);
  });

  it("has one prompt open at a time", async () => {
    const wallet = await make();
    const both = await Promise.allSettled([
      wallet.sign(payment(wallet.address)),
      wallet.sign(payment(wallet.address)),
    ]);
    expect(both.map((r) => r.status)).toEqual(["fulfilled", "rejected"]);
    expect((both[1] as PromiseRejectedResult).reason).toMatchObject({ reason: "busy" });
    // And the next one is fine again.
    await wallet.sign(payment(wallet.address));
  });

  it("can be called off", async () => {
    const wallet = await make();
    device.behaviour.answersAfter = 10_000;
    const stop = new AbortController();
    const tx = payment(wallet.address);
    const pending = failure(wallet.sign(tx, { signal: stop.signal }));
    stop.abort();
    expect((await pending).reason).toBe("cancelled");
    expect(tx.signatures).toHaveLength(0);
  });

  it("leaves the transaction unsigned when the person closes the prompt", async () => {
    const wallet = await make();
    device.behaviour.closes = true;
    const tx = payment(wallet.address);
    await failure(wallet.sign(tx));
    expect(tx.signatures).toHaveLength(0);
  });
});

describe("a session", () => {
  it("lets the steps right after making a wallet go without another prompt", async () => {
    const wallet = await make({ sessionMs: 60_000 });
    const tx = payment(wallet.address);
    await wallet.sign(tx);
    await wallet.sign(payment(wallet.address));
    expect(signedBy(wallet.address, tx)).toEqual([true]);
    expect(device.prompts).toEqual(["create", "get"]);
  });

  it("ends by itself", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const wallet = await make({ sessionMs: 1_000 });
    vi.advanceTimersByTime(999);
    await wallet.sign(payment(wallet.address));
    expect(device.prompts).toHaveLength(2);

    vi.advanceTimersByTime(1);
    await wallet.sign(payment(wallet.address));
    expect(device.prompts).toHaveLength(3);
  });

  it("can be made longer without another prompt while it runs", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const wallet = await make({ sessionMs: 1_000 });
    vi.advanceTimersByTime(900);
    await wallet.session(1_000);
    vi.advanceTimersByTime(900);
    await wallet.sign(payment(wallet.address));
    expect(device.prompts).toHaveLength(2);
  });

  it("ends when the page is put away, and with forget()", async () => {
    const page = new EventTarget();
    vi.stubGlobal("addEventListener", page.addEventListener.bind(page));
    vi.stubGlobal("removeEventListener", page.removeEventListener.bind(page));
    const wallet = await make({ sessionMs: 60_000 });
    page.dispatchEvent(new Event("pagehide"));
    await wallet.sign(payment(wallet.address));
    expect(device.prompts).toHaveLength(3);

    await wallet.session(60_000);
    wallet.forget();
    await wallet.sign(payment(wallet.address));
    expect(device.prompts).toHaveLength(5);
  });

  it("can be ended when its steps are done, and local data stays open", async () => {
    const wallet = await make({ sessionMs: 60_000 });
    const blob = await wallet.seal("text");
    await wallet.session(0);
    expect(await wallet.unseal(blob)).toBe("text");
    expect(device.prompts).toHaveLength(2);
    await wallet.sign(payment(wallet.address));
    expect(device.prompts).toHaveLength(3);
    // Ending one that does not run asks nobody either.
    await wallet.session(0);
    expect(device.prompts).toHaveLength(3);
  });

  it("is never longer than five minutes", async () => {
    await expect(make({ sessionMs: MAX_SESSION_MS + 1 })).rejects.toThrow(RangeError);
    await expect(make({ sessionMs: Number.NaN })).rejects.toThrow(RangeError);
    expect(device.prompts).toEqual([]);
    const wallet = await make();
    await expect(wallet.session(-1)).rejects.toThrow(RangeError);
  });
});

describe("local data", () => {
  it("is sealed and opened without another prompt while the wallet is open", async () => {
    const before = await make();
    const blob = await before.seal("+447700900215");
    const after = await openPasskeyWallet();
    expect(await after.unseal(blob)).toBe("+447700900215");
    expect(device.prompts).toEqual(["create", "get", "get"]);
  });

  it("asks again after forget()", async () => {
    const wallet = await make();
    const blob = await wallet.seal("text");
    wallet.forget();
    expect(await wallet.unseal(blob)).toBe("text");
    expect(await wallet.unseal(blob)).toBe("text");
    expect(device.prompts).toHaveLength(3);
  });

  it("does not open in somebody else's wallet", async () => {
    const mine = await make();
    const theirs = await make();
    await expect(theirs.unseal(await mine.seal("text"))).rejects.toThrow(/not sealed by this/);
  });
});

describe("the secrets", () => {
  it("are wiped from every answer the browser gave", async () => {
    const wallet = await make({ sessionMs: 60_000 });
    await wallet.sign(payment(wallet.address));
    wallet.forget();
    await wallet.sign(payment(wallet.address));
    await openPasskeyWallet();
    expect(device.handedOut.length).toBe(4);
    for (const bytes of device.handedOut) expect([...bytes].every((b) => b === 0)).toBe(true);
  });

  it("cannot be read from the wallet", async () => {
    const wallet = await make({ sessionMs: 60_000 });
    expect(Object.keys(wallet).sort()).toEqual([
      "address",
      "credentialId",
      "forget",
      "networkPassphrase",
      "seal",
      "session",
      "sign",
      "signAuthEntry",
      "unseal",
    ]);
    expect(Object.keys(JSON.parse(JSON.stringify(wallet)) as object)).toEqual([
      "address",
      "credentialId",
      "networkPassphrase",
    ]);
    expect(Object.isFrozen(wallet)).toBe(true);
  });
});
