import {
  Address,
  Asset,
  Keypair,
  Networks,
  nativeToScVal,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { computeEntryAuthDigest } from "smart-account-kit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toBase64Url } from "./bytes";
import { PasskeyError } from "./errors";
import { FakeAuthenticator, type Behaviour } from "./fake-authenticator";
import { FakeChain, keyData } from "./fake-chain";
import {
  asContractOwner,
  createSmartWallet,
  openEitherWallet,
  openSmartWallet,
  type SmartWallet,
} from "./smart";
import { addressOfPasskey } from "./smart-account";
import { createPasskeyWallet, openPasskeyWallet } from "./wallet";

let device: FakeAuthenticator;
let chain: FakeChain;

/** A device whose passkeys give no secret, unless told otherwise. */
function onDevice(behaviour: Partial<Behaviour> = {}): void {
  device = new FakeAuthenticator({ prfAtCreation: false, prfWhenAsked: false, ...behaviour });
  vi.stubGlobal("navigator", { credentials: device.credentials });
  vi.stubGlobal("PublicKeyCredential", device.PublicKeyCredential);
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("location", { hostname: "app.example", origin: "https://app.example" });
}

beforeEach(() => {
  onDevice();
  chain = new FakeChain();
  vi.stubGlobal("fetch", chain.fetch);
});
afterEach(() => vi.unstubAllGlobals());

const NAME = "Example wallet";
const make = (options: object = {}) =>
  createSmartWallet({ name: NAME, send: chain.run, ...options });

async function failure(call: Promise<unknown>): Promise<PasskeyError> {
  const error = await call.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(PasskeyError);
  return error as PasskeyError;
}

/** What somebody else's transaction asks this wallet to approve: a call with one inside it. */
function approval(address: string): xdr.SorobanAuthorizationEntry {
  const xlm = new Address(Asset.native().contractId(Networks.TESTNET)).toScAddress();
  const call = (name: string, inner: xdr.SorobanAuthorizedInvocation[] = []) =>
    new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({
          contractAddress: xlm,
          functionName: name,
          args: [nativeToScVal(1n, { type: "i128" })],
        }),
      ),
      subInvocations: inner,
    });
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddressV2(
      new xdr.SorobanAddressCredentials({
        address: new Address(address).toScAddress(),
        nonce: 5n,
        signatureExpirationLedger: 0,
        signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: call("pay", [call("transfer")]),
  });
}

describe("the address of a smart wallet", () => {
  it("follows from the passkey's id alone", () => {
    // Worked out by smart-account-kit 0.11.1 itself. Another address would be an empty wallet.
    const id = "AAECAwQFBgcICQoLDA0ODw";
    const known = "CA7N2L2QYROHAZU7NN7HAIUGJTSQRNFQUKUD4WW622FNPRWHYVDWL4JP";
    expect(addressOfPasskey(id, Networks.TESTNET)).toBe(known);
    expect(addressOfPasskey(id, Networks.PUBLIC)).not.toBe(known);
  });
});

describe("making a smart wallet", () => {
  it("takes the passkey that gave no secret, without another prompt", async () => {
    const error = await failure(createPasskeyWallet({ name: NAME, orSmart: true }));
    expect(error.reason).toBe("no_prf");
    expect(device.discarded).toEqual([]);

    const wallet = await make({ passkey: error.passkey! });
    expect(wallet.address).toBe(addressOfPasskey(device.passkeys[0]!.id, Networks.TESTNET));
    expect(wallet.address).toMatch(/^C[A-Z2-7]{55}$/);
    expect(device.prompts).toEqual(["create", "get"]);
    expect([...chain.wallets.keys()]).toEqual([wallet.address]);
  });

  it("skips the second prompt when the passkey says at once that it gives none", async () => {
    onDevice({ saysItHasNoSecret: true });
    const steps: string[] = [];
    const error = await failure(
      createPasskeyWallet({ name: NAME, orSmart: true, onStep: (step) => steps.push(step) }),
    );
    await make({ passkey: error.passkey! });
    expect(steps).toEqual(["make"]);
    expect(device.prompts).toEqual(["create"]);
  });

  it("makes a passkey of its own when it gets none", async () => {
    const wallet = await make();
    expect(device.prompts).toEqual(["create"]);
    expect(wallet.credentialId).toBe(device.passkeys[0]!.id);
  });

  it("gives the wallet to this passkey and to nobody else", async () => {
    const wallet = await make();
    const raw = await crypto.subtle.exportKey("raw", device.passkeys[0]!.keys.publicKey);
    const { signers } = chain.wallets.get(wallet.address)!;
    expect(signers).toHaveLength(1);
    expect(signers[0]![2]).toEqual(keyData(new Uint8Array(raw), wallet.credentialId));
  });

  it("finds the wallet again when only the answer was lost", async () => {
    const { passkey } = await failure(createPasskeyWallet({ name: NAME, orSmart: true }));
    const lost = async (creation: xdr.Operation) => {
      await chain.run(creation);
      throw new Error("the connection dropped");
    };
    await expect(make({ passkey, send: lost })).rejects.toThrow("the connection dropped");
    const send = vi.fn();
    const wallet = await make({ passkey, send });
    expect(send).not.toHaveBeenCalled();
    expect(wallet.address).toBe([...chain.wallets.keys()][0]);
  });

  it("says when Stellar cannot check the passkey, or cannot be asked", async () => {
    onDevice({ makesRsa: true });
    expect((await failure(make())).reason).toBe("unsupported");
    onDevice();
    chain.offline = true;
    expect((await failure(make())).reason).toBe("offline");
  });

  it("works on the test network, and elsewhere only when told with what", async () => {
    await expect(make({ networkPassphrase: Networks.PUBLIC })).rejects.toThrow(TypeError);
    await expect(
      make({ networkPassphrase: Networks.PUBLIC, rpcUrl: "https://rpc.example" }),
    ).rejects.toThrow(/`parts`/);
    expect(device.prompts).toEqual([]);
  });

  it("makes no wallet with code that it could not sign for", async () => {
    const parts = partsOf((await make()).address);
    device.prompts.length = 0;
    await expect(make({ parts: { ...parts, accountCode: "ab".repeat(32) } })).rejects.toThrow(
      /accountCode/,
    );
    await expect(make({ parts: { ...parts, verifier: "nonsense" } })).rejects.toThrow(/verifier/);
    expect(device.prompts).toEqual([]);

    // The same hash in capitals is the same code, when it is made and when it is opened.
    const capitals = { ...parts, accountCode: parts.accountCode.toUpperCase() };
    const wallet = await make({ parts: capitals });
    expect((await openSmartWallet({ parts: capitals })).address).toBe(wallet.address);
  });
});

/** The code and the verifier of a wallet that was made on the stand-in chain. */
function partsOf(address: string) {
  const { code, signers } = chain.wallets.get(address)!;
  return { accountCode: code, verifier: signers[0]![1] };
}

/** A key pair of somebody else, as the 65 bytes that a wallet stores. */
async function strangersKey(): Promise<Uint8Array> {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  return new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
}

/** The stand-in chain, except that it answers `method` with `answer`, or not at all. */
function exceptThat(method: string, answer: object | "nothing") {
  const { fetch } = chain;
  vi.stubGlobal("fetch", async (url: unknown, init?: RequestInit): Promise<Response> => {
    const { id, method: asked } = JSON.parse(String(init?.body)) as { id: number; method: string };
    if (asked !== method) return fetch(url, init);
    if (answer === "nothing") throw new TypeError("no connection");
    return new Response(JSON.stringify({ jsonrpc: "2.0", id, result: answer }), {
      headers: { "Content-Type": "application/json" },
    });
  });
}

describe("an address that somebody else got to first", () => {
  /** A passkey that was made and has no wallet yet, and the place where its wallet belongs. */
  async function waiting() {
    const model = partsOf((await make()).address);
    const { passkey } = await failure(createPasskeyWallet({ name: NAME, orSmart: true }));
    const address = addressOfPasskey(passkey!.credentialId, Networks.TESTNET);
    return { passkey: passkey!, address, model, send: vi.fn() };
  }

  it("is not taken for the wallet when it names this passkey with another key", async () => {
    const { passkey, address, model, send } = await waiting();
    // Everything as the package makes it, but the key beside the passkey's id is a stranger's.
    const theirs = keyData(await strangersKey(), passkey.credentialId);
    chain.wallets.set(address, {
      code: model.accountCode,
      rules: 1,
      signers: [["External", model.verifier, theirs]],
      policies: [],
    });
    expect((await failure(make({ passkey, send }))).reason).toBe("not_found");
    expect(send).not.toHaveBeenCalled();

    // With its own key there, it is the wallet: only the answer of the creation was lost.
    const own = keyData(passkey.publicKey!, passkey.credentialId);
    chain.wallets.get(address)!.signers = [["External", model.verifier, own]];
    expect((await make({ passkey, send })).address).toBe(address);
    expect(send).not.toHaveBeenCalled();
  });

  it("is another contract and not a failed connection, when it runs other code", async () => {
    const { passkey, address, send } = await waiting();
    chain.wallets.set(address, { code: "ab".repeat(32), rules: 1, signers: [], policies: [] });
    chain.asked.length = 0;
    expect((await failure(make({ passkey, send }))).reason).toBe("not_found");
    expect((await failure(openSmartWallet())).reason).toBe("not_found");
    // A contract with other code is asked nothing.
    expect(chain.asked).not.toContain("simulateTransaction");
    expect(send).not.toHaveBeenCalled();
  });

  it("is another contract when it has the code and no answer, and offline only without a line", async () => {
    const { passkey, address, model, send } = await waiting();
    const own = keyData(passkey.publicKey!, passkey.credentialId);
    chain.wallets.set(address, {
      code: model.accountCode,
      rules: 1,
      signers: [["External", model.verifier, own]],
      policies: [],
    });
    exceptThat("simulateTransaction", { error: "HostError: Error(Storage, MissingValue)" });
    expect((await failure(make({ passkey, send }))).reason).toBe("not_found");
    expect((await failure(openSmartWallet())).reason).toBe("not_found");

    exceptThat("simulateTransaction", "nothing");
    expect((await failure(make({ passkey, send }))).reason).toBe("offline");
    exceptThat("getLedgerEntries", "nothing");
    expect((await failure(make({ passkey, send }))).reason).toBe("offline");
    expect(send).not.toHaveBeenCalled();
  });
});

describe("coming back", () => {
  it("opens the same wallet with nothing stored, and one prompt", async () => {
    const before = await make();
    const after = await openSmartWallet();
    expect(after.address).toBe(before.address);
    expect(device.prompts).toEqual(["create", "get"]);
  });

  it("asks the passkey for no secret, also where it would give one", async () => {
    await make();
    device.behaviour = { ...device.behaviour, prfWhenAsked: true };
    await openSmartWallet({ credentialId: device.passkeys[0]!.id });
    expect(device.getRequests.at(-1)!.extensions).toBeUndefined();
    expect(device.handedOut).toEqual([]);
  });

  it("goes on from a passkey that has just answered", async () => {
    const before = await make();
    const error = await failure(openPasskeyWallet());
    expect(error.reason).toBe("no_prf");
    const after = await openSmartWallet({ passkey: error.passkey! });
    expect(after.address).toBe(before.address);
    expect(device.prompts).toEqual(["create", "get"]);
  });

  it("finds nothing for a passkey without a wallet", async () => {
    await device.credentials.create({
      publicKey: {
        challenge: new Uint8Array(32),
        rp: { name: NAME },
        user: { id: new Uint8Array(32), name: NAME, displayName: NAME },
        pubKeyCredParams: [],
      },
    });
    expect((await failure(openSmartWallet())).reason).toBe("not_found");
  });

  it("does not open a wallet that somebody else has a say in", async () => {
    const { address } = await make();
    const wallet = chain.wallets.get(address)!;
    const another = Keypair.random().publicKey();
    const { signers } = wallet;
    for (const change of [
      { code: "ab".repeat(32) },
      { rules: 2 },
      { signers: [...signers, signers[0]!] },
      { signers: [["External", another, signers[0]![2]]] },
      { signers: [["Delegated", signers[0]![1], signers[0]![2]]] },
      { policies: [another] },
    ]) {
      chain.wallets.set(address, { ...wallet, ...change } as typeof wallet);
      expect((await failure(openSmartWallet())).reason).toBe("not_found");
    }
  });

  it("does not open a wallet that names another key for this passkey", async () => {
    const { address, credentialId } = await make();
    const other = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
      "sign",
      "verify",
    ])) as CryptoKeyPair;
    const raw = new Uint8Array(await crypto.subtle.exportKey("raw", other.publicKey));
    const wallet = chain.wallets.get(address)!;
    wallet.signers[0]![2] = keyData(raw, credentialId);
    expect((await failure(openSmartWallet())).reason).toBe("not_found");
  });

  it("says that Stellar could not be asked, and not that the wallet is gone", async () => {
    await make();
    chain.offline = true;
    expect((await failure(openSmartWallet())).reason).toBe("offline");
  });

  it("waits a few seconds for a slow server of Stellar's, and not for good", async () => {
    const before = await make();
    const silent = vi.fn(() => new Promise<Response>(() => {}));
    // The first question of each kind never gets an answer.
    const kinds = new Set<string>();
    const slowAtFirst = vi.fn((url: string, init?: RequestInit) => {
      const { method } = JSON.parse(String(init?.body)) as { method: string };
      if (kinds.has(method)) return chain.fetch(url, init);
      kinds.add(method);
      return silent();
    });
    vi.useFakeTimers();
    try {
      vi.stubGlobal("fetch", slowAtFirst);
      const after = openSmartWallet();
      for (const kind of [1, 2]) {
        await vi.waitFor(() => expect(kinds.size).toBe(kind));
        await vi.advanceTimersByTimeAsync(3_000);
      }
      expect((await after).address).toBe(before.address);
      expect([...kinds]).toEqual(["getLedgerEntries", "simulateTransaction"]);

      vi.stubGlobal("fetch", silent.mockClear());
      const failed = failure(openSmartWallet());
      await vi.waitFor(() => expect(silent).toHaveBeenCalled());
      await vi.advanceTimersByTimeAsync(15_000);
      expect((await failed).reason).toBe("offline");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("coming back where nobody knows which kind it is", () => {
  it("opens the smart wallet also where the same passkey gives a secret, and asks once", async () => {
    const { address } = await make();
    // The passkey was copied to a device of which the browser can do more.
    device.behaviour = { ...device.behaviour, prfWhenAsked: true };
    expect((await openPasskeyWallet()).address).toMatch(/^G/);
    device.prompts.length = 0;
    expect((await openEitherWallet({ sessionMs: 60_000 })).address).toBe(address);
    expect(device.prompts).toEqual(["get"]);
  });

  it("opens the classic wallet of a passkey that has no smart one", async () => {
    onDevice({ prfWhenAsked: true });
    const { address } = await createPasskeyWallet({ name: NAME });
    const wallet = await openEitherWallet({ sessionMs: 60_000 });
    expect(wallet.address).toBe(address);
    expect(device.prompts).toEqual(["create", "get", "get"]);
  });

  it("says that this browser cannot open a classic wallet, and not that there is none", async () => {
    onDevice({ prfWhenAsked: true });
    await createPasskeyWallet({ name: NAME });
    device.behaviour = { ...device.behaviour, prfWhenAsked: false };
    expect((await failure(openEitherWallet())).reason).toBe("no_prf");
  });

  it("does not take one for the other while Stellar cannot be asked", async () => {
    await make();
    device.behaviour = { ...device.behaviour, prfWhenAsked: true };
    chain.offline = true;
    expect((await failure(openEitherWallet())).reason).toBe("offline");
  });

  it("passes on why the passkey did not answer", async () => {
    await make();
    device.behaviour = { ...device.behaviour, closes: true };
    expect((await failure(openEitherWallet())).reason).toBe("not_found");
  });
});

describe("approving", () => {
  let wallet: SmartWallet;
  beforeEach(async () => {
    wallet = await make();
  });

  it("asks for the passkey and signs exactly this approval", async () => {
    const entry = approval(wallet.address);
    const signed = await wallet.signAuthEntry(entry, { validUntilLedger: 1234 });
    expect(device.prompts).toEqual(["create", "get"]);
    expect(signed.rootInvocation.toXdr("base64")).toBe(entry.rootInvocation.toXdr("base64"));

    // One rule is named for each of the two calls, and the digest covers them.
    const { authDigest } = computeEntryAuthDigest(
      Networks.TESTNET,
      entry,
      1234,
      [0, 0],
      "preimage-v1",
    );
    expect(device.getRequests.at(-1)!.challenge).toEqual(new Uint8Array(authDigest));
    expect(device.getRequests.at(-1)!.extensions).toBeUndefined();

    if (signed.credentials.type !== "sorobanCredentialsAddressV2") throw new Error("not signed");
    const payload = scValToNative(signed.credentials.addressV2.signature) as {
      context_rule_ids: number[];
      signers: unknown;
    };
    expect(payload.context_rule_ids).toEqual([0, 0]);
    expect(signed.credentials.addressV2.signatureExpirationLedger).toBe(1234);
  });

  it("gives the proof that the verifier reads, signed by the passkey", async () => {
    const entry = approval(wallet.address);
    const signed = await wallet.signAuthEntry(entry, { validUntilLedger: 9 });
    if (signed.credentials.type !== "sorobanCredentialsAddressV2") throw new Error("not signed");
    const { signature } = signed.credentials.addressV2;
    if (signature.type !== "scvMap") throw new Error("not a payload");
    const signers = signature.map!.find((e) => scValToNative(e.key) === "signers")!.val;
    if (signers.type !== "scvMap") throw new Error("no signers");
    const proof = signers.map![0]!.val;
    if (proof.type !== "scvBytes") throw new Error("no proof");
    const parts = scValToNative(xdr.ScVal.fromXdr(proof.bytes.toBytes())) as Record<
      string,
      Uint8Array
    >;
    expect(Object.keys(parts)).toEqual(["authenticator_data", "client_data", "signature"]);
    expect(parts.signature).toHaveLength(64);
    const note = JSON.parse(new TextDecoder().decode(parts.client_data)) as { challenge: string };
    expect(note.challenge).toBe(toBase64Url(device.getRequests.at(-1)!.challenge as Uint8Array));
  });

  it("gives nothing when the person closes the prompt, or when it can be called off", async () => {
    device.behaviour.closes = true;
    const entry = approval(wallet.address);
    expect((await failure(wallet.signAuthEntry(entry, { validUntilLedger: 9 }))).reason).toBe(
      "not_found",
    );
    device.behaviour = { ...device.behaviour, closes: false, answersAfter: 10_000 };
    const stop = new AbortController();
    const pending = failure(
      wallet.signAuthEntry(entry, { validUntilLedger: 9, signal: stop.signal }),
    );
    stop.abort();
    expect((await pending).reason).toBe("cancelled");
  });

  it("gives nothing when another key has answered", async () => {
    const other = new FakeAuthenticator();
    const signed = vi.spyOn(device.credentials, "get").mockImplementation(async (request) => {
      await other.credentials.create({
        publicKey: {
          challenge: new Uint8Array(32),
          rp: { name: NAME },
          user: { id: new Uint8Array(32), name: NAME, displayName: NAME },
          pubKeyCredParams: [],
        },
      });
      return other.credentials.get({ publicKey: { ...request.publicKey!, allowCredentials: [] } });
    });
    const call = wallet.signAuthEntry(approval(wallet.address), { validUntilLedger: 9 });
    expect((await failure(call)).reason).toBe("blocked");
    signed.mockRestore();
  });

  it("refuses to approve for another account", async () => {
    const entry = approval(Keypair.random().publicKey());
    const call = wallet.signAuthEntry(entry, { validUntilLedger: 9 });
    await expect(call).rejects.toThrow(/another account/);
    expect(device.prompts).toEqual(["create"]);
  });

  it("is an owner for @mergenpay/sdk, with somebody else to pay the fees", async () => {
    const feePayer = Keypair.random();
    const owner = asContractOwner(wallet, feePayer);
    expect(owner).toMatchObject({ address: wallet.address, feePayer });
    const entry = approval(wallet.address);
    const signed = await owner.signAuthEntry(entry.toXdr("base64"), { validUntilLedger: 77 });
    const back = xdr.SorobanAuthorizationEntry.fromXdr(signed, "base64");
    expect(back.rootInvocation.toXdr("base64")).toBe(entry.rootInvocation.toXdr("base64"));
  });

  it("approves nothing for an SDK that works on another network", async () => {
    const owner = asContractOwner(wallet, Keypair.random());
    const entry = approval(wallet.address).toXdr("base64");
    const elsewhere = { validUntilLedger: 77, networkPassphrase: Networks.PUBLIC };
    await expect(owner.signAuthEntry(entry, elsewhere)).rejects.toThrow(/another network/);
    expect(device.prompts).toEqual(["create"]);
    const here = { validUntilLedger: 77, networkPassphrase: Networks.TESTNET };
    await expect(owner.signAuthEntry(entry, here)).resolves.toEqual(expect.any(String));
  });
});

describe("local data", () => {
  it("opens again with the same passkey, and in no other wallet", async () => {
    const before = await make();
    const blob = await before.seal("+447700900215");
    expect(blob).not.toContain("7700900215");
    const after = await openSmartWallet();
    expect(await after.unseal(blob)).toBe("+447700900215");

    const other = await make();
    await expect(other.unseal(blob)).rejects.toMatchObject({ name: "SealError" });
  });

  it("is refused when the passkey does not hand out what it takes", async () => {
    const blob = await (await make()).seal("text");
    device.behaviour.keepsTheHandle = true;
    const wallet = await openSmartWallet();
    expect(wallet.canSeal).toBe(false);
    await expect(wallet.seal("text")).rejects.toMatchObject({ name: "SealError" });
    await expect(wallet.unseal(blob)).rejects.toMatchObject({ name: "SealError" });
  });
});
