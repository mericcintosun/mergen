// @vitest-environment happy-dom
import type { PasskeyWallet } from "@mergenpay/passkey";
import { xdr, type Transaction } from "@stellar/stellar-sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readSaved, readUnfinished, writeSaved, type Note } from "../device";
import { FRIEND, OWN, SMART, addressOf, keys, transactionOf } from "../test-kit";
import { passkeyName, type PasskeyKit } from "./passkey";

const mergenPasskey = vi.hoisted(() => ({
  createPasskeyWallet: vi.fn(),
  openPasskeyWallet: vi.fn(),
}));
vi.mock("@mergenpay/passkey", () => mergenPasskey);
const smartPasskey = vi.hoisted(() => ({
  createSmartWallet: vi.fn(),
  openEitherWallet: vi.fn(),
  openSmartWallet: vi.fn(),
}));
vi.mock("@mergenpay/passkey/smart", () => smartPasskey);

const NOTE: Note = {
  number: { e164: OWN, identifier: "a".repeat(64), source: "demo" },
  people: { ["b".repeat(64)]: { mark: 3, owner: addressOf("stranger") } },
};
const EMPTY: Note = { number: null, people: {} };
/** A passkey as the package hands it over when it has no wallet of the ordinary kind. */
const passkeyNamed = (credentialId: string, publicKey: Uint8Array | null = new Uint8Array(65)) => ({
  credentialId,
  publicKey,
  handle: new Uint8Array(32),
  assertion: null,
});
const refused = (reason: string, passkey: ReturnType<typeof passkeyNamed> | null = null) =>
  Object.assign(new Error(reason), { reason, passkey });
/** Sends the call that creates a smart wallet. The fake package never gets that far. */
const create = vi.fn(async () => undefined);

/** A wallet whose notes are really sealed, with a key that only it has. */
async function walletWith(credentialId: string): Promise<PasskeyWallet> {
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
    "encrypt",
    "decrypt",
  ]);
  const iv = new Uint8Array(12);
  return {
    address: keys.passkey.publicKey(),
    credentialId,
    seal: async (text: string) => {
      const sealed = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        key,
        new TextEncoder().encode(text),
      );
      return btoa(String.fromCharCode(...new Uint8Array(sealed)));
    },
    unseal: async (blob: string) => {
      const sealed = Uint8Array.from(atob(blob), (c) => c.charCodeAt(0));
      const open = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, sealed);
      return new TextDecoder().decode(open);
    },
    sign: vi.fn(async (tx: Transaction) => {
      tx.sign(keys.passkey);
      return tx;
    }),
    signAuthEntry: vi.fn(async (entry) => entry),
  } as unknown as PasskeyWallet;
}

/** The module as a page has it right after it was loaded: no wallet is open. */
async function freshPage(): Promise<PasskeyKit> {
  vi.resetModules();
  return (await import("./passkey")).passkeyKit;
}

let kit: PasskeyKit;
beforeEach(async () => {
  localStorage.clear();
  vi.resetAllMocks();
  kit = await freshPage();
});

const stored = () => JSON.stringify({ ...localStorage });

describe("making a wallet", () => {
  it("keeps the passkey's name on this device, so that it can be opened again", async () => {
    const wallet = await walletWith("passkey-1");
    mergenPasskey.createPasskeyWallet.mockResolvedValue(wallet);
    expect(readSaved()).toBeNull();
    expect(await kit.make(create)).toEqual({ ok: true, value: { address: addressOf("passkey") } });
    expect(readSaved()).toEqual({ v: 1, passkey: "passkey-1", sealed: expect.any(String) });
    // Neither the address nor anything else about it is written down.
    expect(stored()).not.toContain(addressOf("passkey"));
    // It has no number yet, and says so to the next visit, which then does not ask for one.
    const later = await freshPage();
    mergenPasskey.openPasskeyWallet.mockResolvedValue(wallet);
    expect(await later.open()).toMatchObject({ ok: true, value: { note: EMPTY } });
  });

  it("gives the passkey a name that says nothing about the person", async () => {
    mergenPasskey.createPasskeyWallet.mockResolvedValue(await walletWith("passkey-1"));
    await kit.make(create);
    const [{ name }] = mergenPasskey.createPasskeyWallet.mock.calls[0] as [{ name: string }];
    // The product and the day, so that two can be told apart in the device's own list.
    expect(name).toBe(passkeyName());
    expect(passkeyName(new Date(2026, 11, 19))).toBe("Mergen Dec 19");
    // Nothing that looks like a phone number or an email.
    expect(name).not.toMatch(/[@+]|\d{3}/);
    document.documentElement.lang = "tr";
    expect(passkeyName(new Date(2026, 11, 19))).toBe("Mergen 19 Ara");
    document.documentElement.lang = "";
  });

  it("says why there is none, in the few words the screens have", async () => {
    const reasons = {
      cancelled: "cancelled",
      unsupported: "unsupported",
      no_prf: "unsupported",
      // The browser did not ask at all. That is no reason to say that it never can.
      blocked: "failed",
      not_found: "not_found",
      busy: "failed",
      exists: "failed",
      "something new": "failed",
    };
    for (const [reason, said] of Object.entries(reasons)) {
      mergenPasskey.createPasskeyWallet.mockRejectedValueOnce(refused(reason));
      expect(await kit.make(create), reason).toEqual({ ok: false, reason: said });
    }
    mergenPasskey.createPasskeyWallet.mockRejectedValueOnce(undefined);
    expect(await kit.make(create)).toEqual({ ok: false, reason: "failed" });
    expect(readSaved()).toBeNull();
  });

  it("finishes a passkey that was made and not opened, and makes no second one", async () => {
    mergenPasskey.createPasskeyWallet.mockRejectedValueOnce(
      refused("cancelled", passkeyNamed("passkey-1")),
    );
    // Something was made, so it does not say "cancelled": one more press finishes it.
    expect(await kit.make(create)).toEqual({ ok: false, reason: "unfinished" });

    mergenPasskey.openPasskeyWallet.mockResolvedValueOnce(await walletWith("passkey-1"));
    expect((await kit.make(create)).ok).toBe(true);
    expect(mergenPasskey.createPasskeyWallet).toHaveBeenCalledTimes(1);
    expect(mergenPasskey.openPasskeyWallet).toHaveBeenCalledWith(
      expect.objectContaining({ credentialId: "passkey-1" }),
    );
  });

  it("says that one more press finishes it, as long as the passkey is there and was not asked", async () => {
    // The browser wanted another press before it asks again, or another prompt was open.
    mergenPasskey.createPasskeyWallet.mockRejectedValueOnce(
      refused("blocked", passkeyNamed("passkey-1")),
    );
    expect(await kit.make(create)).toEqual({ ok: false, reason: "unfinished" });
    for (const reason of ["blocked", "cancelled", "busy"]) {
      mergenPasskey.openPasskeyWallet.mockRejectedValueOnce(refused(reason));
      expect(await kit.make(create), reason).toEqual({ ok: false, reason: "unfinished" });
    }
    expect(mergenPasskey.createPasskeyWallet).toHaveBeenCalledTimes(1);
    expect(readSaved()).toBeNull();
  });

  it("makes a new one when the unfinished passkey is gone", async () => {
    mergenPasskey.createPasskeyWallet.mockRejectedValueOnce(
      refused("cancelled", passkeyNamed("passkey-1")),
    );
    await kit.make(create);
    // The person removed it from their list. Asking for it again can never work.
    mergenPasskey.openPasskeyWallet.mockRejectedValue(refused("not_found"));
    mergenPasskey.createPasskeyWallet.mockResolvedValue(await walletWith("passkey-2"));
    await kit.make(create);
    expect((await kit.make(create)).ok).toBe(true);
    expect(readSaved()?.passkey).toBe("passkey-2");
  });
});

describe("what the wallet remembers", () => {
  it("is sealed: no number and nobody who was paid can be read from the storage", async () => {
    mergenPasskey.createPasskeyWallet.mockResolvedValue(await walletWith("passkey-1"));
    await kit.make(create);
    await kit.remember(NOTE);
    const sealed = readSaved()?.sealed ?? "";
    expect(sealed.length).toBeGreaterThan(0);
    for (const text of [stored(), stored().replace(/\D/g, ""), atob(sealed)]) {
      expect(text).not.toContain(OWN.slice(1));
      expect(text).not.toContain(OWN.slice(3));
      expect(text).not.toContain(addressOf("stranger"));
      expect(text).not.toContain("a".repeat(64));
    }
  });

  it("is there again on the next visit, once the passkey has opened it", async () => {
    const wallet = await walletWith("passkey-1");
    mergenPasskey.createPasskeyWallet.mockResolvedValue(wallet);
    await kit.make(create);
    await kit.remember(NOTE);

    const later = await freshPage();
    mergenPasskey.openPasskeyWallet.mockResolvedValue(wallet);
    expect(await later.open()).toEqual({
      ok: true,
      value: { address: addressOf("passkey"), note: NOTE },
    });
    expect(mergenPasskey.openPasskeyWallet).toHaveBeenCalledWith(
      expect.objectContaining({ credentialId: "passkey-1" }),
    );
    // This device knows which kind it is, and looks for no other.
    expect(smartPasskey.openEitherWallet).not.toHaveBeenCalled();
  });

  it("is nothing when it cannot be opened, and the wallet opens all the same", async () => {
    writeSaved("passkey-1", "AAAA");
    mergenPasskey.openPasskeyWallet.mockResolvedValue(await walletWith("passkey-1"));
    expect(await kit.open()).toMatchObject({ ok: true, value: { note: null } });
  });

  it("is not read by another wallet that the person picked", async () => {
    const other = await walletWith("passkey-2");
    const unseal = vi.spyOn(other, "unseal");
    writeSaved("passkey-1", await other.seal(JSON.stringify(NOTE)));
    smartPasskey.openEitherWallet.mockResolvedValue(other);
    expect(await kit.open({ pick: true })).toMatchObject({ ok: true, value: { note: null } });
    expect(unseal).not.toHaveBeenCalled();
    expect(readSaved()).toEqual({ v: 1, passkey: "passkey-2", sealed: null });
  });

  it("replaces what was there before", async () => {
    const wallet = await walletWith("passkey-1");
    mergenPasskey.createPasskeyWallet.mockResolvedValue(wallet);
    await kit.make(create);
    await kit.remember(NOTE);
    await kit.remember({ ...NOTE, number: { ...NOTE.number!, e164: FRIEND } });
    const text = await wallet.unseal(readSaved()!.sealed!);
    expect(text).toContain(FRIEND);
    expect(text).not.toContain(OWN);
  });
});

describe("opening and signing", () => {
  const opened = async () => {
    const wallet = await walletWith("passkey-1");
    smartPasskey.openEitherWallet.mockResolvedValueOnce(wallet);
    await kit.open({ pick: true });
    return wallet;
  };

  it("says why it did not open, and keeps what was saved", async () => {
    writeSaved("passkey-1", "AAAA");
    mergenPasskey.openPasskeyWallet.mockRejectedValueOnce(refused("cancelled"));
    expect(await kit.open()).toEqual({ ok: false, reason: "cancelled" });
    expect(readSaved()).toEqual({ v: 1, passkey: "passkey-1", sealed: "AAAA" });
  });

  it("signs the transaction it was given", async () => {
    await opened();
    const tx = await transactionOf(addressOf("passkey"));
    expect(await kit.sign(tx)).toBeNull();
    expect(keys.passkey.verify(tx.hash(), tx.signatures[0]!.signature)).toBe(true);
  });

  it("tells a person who said no from a wallet that could not", async () => {
    const wallet = await opened();
    const tx = await transactionOf(addressOf("passkey"));
    vi.mocked(wallet.sign).mockRejectedValueOnce(refused("cancelled"));
    expect(await kit.sign(tx)).toBe("cancelled");
    vi.mocked(wallet.sign).mockRejectedValueOnce(refused("busy"));
    expect(await kit.sign(tx)).toBe("wallet_failed");
    expect(tx.signatures).toHaveLength(0);
  });

  it("approves its part of somebody else's transaction, for a limited time", async () => {
    const wallet = await opened();
    const entry = {} as xdr.SorobanAuthorizationEntry;
    expect(await kit.signAuthEntry(entry, 120)).toBe(entry);
    expect(wallet.signAuthEntry).toHaveBeenCalledWith(entry, { validUntilLedger: 120 });
  });

  it("stays open for the steps after it, and says when it will ask again", async () => {
    vi.useFakeTimers();
    try {
      const session = vi.fn(async () => undefined);
      const wallet = Object.assign(await walletWith("passkey-1"), { session });
      smartPasskey.openEitherWallet.mockResolvedValueOnce(wallet);
      await kit.open({ pick: true });
      expect(kit.asks()).toBe(false);
      // It closes after 90 seconds. One that is about to counts as closed already.
      vi.advanceTimersByTime(70_000);
      expect(kit.asks()).toBe(false);
      vi.advanceTimersByTime(10_000);
      expect(kit.asks()).toBe(true);

      session.mockRejectedValueOnce(refused("cancelled"));
      expect(await kit.unlock()).toBe("cancelled");
      expect(kit.asks()).toBe(true);
      expect(await kit.unlock()).toBeNull();
      expect(session).toHaveBeenLastCalledWith(90_000);
      expect(kit.asks()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("signs nothing while no wallet is open", async () => {
    const tx = await transactionOf(addressOf("passkey"));
    expect(await kit.sign(tx)).toBe("wallet_failed");
    await expect(kit.remember(NOTE)).rejects.toThrow();
    expect(localStorage).toHaveLength(0);
  });
});

describe("a passkey that gives no secret", () => {
  /** A smart wallet: it has a contract's address, and approves calls but signs no transaction. */
  async function smartWith(credentialId: string, canSeal = true) {
    const { seal, unseal, signAuthEntry } = await walletWith(credentialId);
    return { address: SMART.address, credentialId, canSeal, seal, unseal, signAuthEntry };
  }
  const passkey = passkeyNamed("passkey-1");

  it("makes a smart wallet instead, from the same passkey", async () => {
    mergenPasskey.createPasskeyWallet.mockRejectedValueOnce(refused("no_prf", passkey));
    smartPasskey.createSmartWallet.mockResolvedValue(await smartWith("passkey-1"));
    expect(await kit.make(create)).toEqual({ ok: true, value: { address: SMART.address } });
    expect(mergenPasskey.createPasskeyWallet).toHaveBeenCalledWith(
      expect.objectContaining({ orSmart: true }),
    );
    expect(smartPasskey.createSmartWallet).toHaveBeenCalledWith(
      expect.objectContaining({ passkey, send: create }),
    );
    expect(readSaved()).toMatchObject({ passkey: "passkey-1", smart: true });
    expect(stored()).not.toContain(SMART.address);
  });

  it("goes on with that passkey when Stellar could not be reached, and asks nobody", async () => {
    mergenPasskey.createPasskeyWallet.mockRejectedValueOnce(refused("no_prf", passkey));
    smartPasskey.createSmartWallet.mockRejectedValueOnce(refused("offline"));
    expect(await kit.make(create)).toEqual({ ok: false, reason: "failed" });
    smartPasskey.createSmartWallet.mockResolvedValue(await smartWith("passkey-1"));
    expect((await kit.make(create)).ok).toBe(true);
    expect(mergenPasskey.createPasskeyWallet).toHaveBeenCalledTimes(1);
    expect(mergenPasskey.openPasskeyWallet).not.toHaveBeenCalled();
  });

  it("still knows its public key when it was finished on a second try", async () => {
    mergenPasskey.createPasskeyWallet.mockRejectedValueOnce(refused("cancelled", passkey));
    await kit.make(create);
    // Browsers tell the public key only while the passkey is made.
    mergenPasskey.openPasskeyWallet.mockRejectedValueOnce(
      refused("no_prf", passkeyNamed("passkey-1", null)),
    );
    smartPasskey.createSmartWallet.mockResolvedValue(await smartWith("passkey-1"));
    expect((await kit.make(create)).ok).toBe(true);
    const [{ passkey: used }] = smartPasskey.createSmartWallet.mock.calls[0] as [
      { passkey: typeof passkey },
    ];
    expect(used.publicKey).toBe(passkey.publicKey);
  });

  it("is given up when Stellar cannot check it, and the next try makes another", async () => {
    mergenPasskey.createPasskeyWallet.mockRejectedValue(refused("no_prf", passkey));
    smartPasskey.createSmartWallet.mockRejectedValue(refused("unsupported"));
    expect(await kit.make(create)).toEqual({ ok: false, reason: "unsupported" });
    await kit.make(create);
    expect(mergenPasskey.createPasskeyWallet).toHaveBeenCalledTimes(2);
    expect(readSaved()).toBeNull();
  });

  it("opens the smart wallet again, with its note, and asks once", async () => {
    const wallet = await smartWith("passkey-1");
    mergenPasskey.createPasskeyWallet.mockRejectedValueOnce(refused("no_prf", passkey));
    smartPasskey.createSmartWallet.mockResolvedValue(wallet);
    await kit.make(create);
    await kit.remember(NOTE);

    const later = await freshPage();
    smartPasskey.openSmartWallet.mockResolvedValue(wallet);
    expect(await later.open()).toEqual({ ok: true, value: { address: SMART.address, note: NOTE } });
    expect(smartPasskey.openSmartWallet).toHaveBeenCalledWith(
      expect.objectContaining({ credentialId: "passkey-1" }),
    );
    // The ordinary kind is not even tried: it would be another wallet, should it ever open.
    expect(mergenPasskey.openPasskeyWallet).not.toHaveBeenCalled();
  });

  it("is recognised on a device that does not know of it, and remembered as what it is", async () => {
    smartPasskey.openEitherWallet.mockResolvedValue(await smartWith("passkey-1"));
    const opened = await kit.open({ pick: true });
    expect(opened).toEqual({ ok: true, value: { address: SMART.address, note: null } });
    expect(readSaved()).toEqual({ v: 1, passkey: "passkey-1", sealed: null, smart: true });
    // Nobody is picked for the person, and nothing else is tried.
    const [options] = smartPasskey.openEitherWallet.mock.calls[0] as [object];
    expect(options).not.toHaveProperty("credentialId");
    expect(mergenPasskey.openPasskeyWallet).not.toHaveBeenCalled();
  });

  it("cannot open a wallet that was made where it gave one, and says so", async () => {
    smartPasskey.openEitherWallet.mockRejectedValue(refused("no_prf", passkey));
    expect(await kit.open({ pick: true })).toEqual({ ok: false, reason: "unsupported" });
    expect(readSaved()).toBeNull();
  });

  it("keeps no number when there is nothing to seal it with", async () => {
    mergenPasskey.createPasskeyWallet.mockRejectedValueOnce(refused("no_prf", passkey));
    smartPasskey.createSmartWallet.mockResolvedValue(await smartWith("passkey-1", false));
    await kit.make(create);
    await kit.remember(NOTE);
    expect(readSaved()).toEqual({ v: 1, passkey: "passkey-1", sealed: null, smart: true });
  });

  it("asks at every approval, and has nothing to open before that", async () => {
    smartPasskey.openEitherWallet.mockResolvedValueOnce(await smartWith("passkey-1"));
    await kit.open({ pick: true });
    expect(kit.asks()).toBe(true);
    expect(await kit.unlock()).toBeNull();
    expect(kit.asks()).toBe(true);
  });

  it("approves, and signs no transaction", async () => {
    const wallet = await smartWith("passkey-1");
    writeSaved("passkey-1", null, true);
    smartPasskey.openSmartWallet.mockResolvedValue(wallet);
    await kit.open();
    expect(await kit.sign(await transactionOf(addressOf("passkey")))).toBe("wallet_failed");
    const entry = {} as xdr.SorobanAuthorizationEntry;
    await kit.signAuthEntry(entry, 120);
    expect(wallet.signAuthEntry).toHaveBeenCalledWith(entry, { validUntilLedger: 120 });
  });
});

describe("a passkey whose wallet is not there yet", () => {
  /** A public key as a browser gives it: 65 bytes that begin with 4. */
  const KEY = Uint8Array.from({ length: 65 }, (_, i) => (i === 0 ? 4 : i));
  const made = passkeyNamed("passkey-1", KEY);
  async function smartWith(credentialId: string) {
    const { seal, unseal, signAuthEntry } = await walletWith(credentialId);
    return { address: SMART.address, credentialId, canSeal: true, seal, unseal, signAuthEntry };
  }
  const kept = () => localStorage.getItem("unfinished");

  it("is forgotten when somebody else has taken its place on Stellar, and the next try starts anew", async () => {
    mergenPasskey.createPasskeyWallet.mockRejectedValueOnce(refused("no_prf", made));
    smartPasskey.createSmartWallet.mockRejectedValueOnce(refused("not_found"));
    // To the person it could not be made, and trying again helps: no wallet of theirs is gone.
    expect(await kit.make(create)).toEqual({ ok: false, reason: "failed" });
    expect(kept()).toBeNull();

    mergenPasskey.createPasskeyWallet.mockResolvedValueOnce(await walletWith("passkey-2"));
    expect((await kit.make(create)).ok).toBe(true);
    expect(mergenPasskey.createPasskeyWallet).toHaveBeenCalledTimes(2);
    expect(readSaved()?.passkey).toBe("passkey-2");
  });

  it("is kept on the device with its public key, and with nothing that it answered", async () => {
    mergenPasskey.createPasskeyWallet.mockRejectedValueOnce(refused("no_prf", made));
    smartPasskey.createSmartWallet.mockRejectedValueOnce(refused("offline"));
    await kit.make(create);
    expect(readUnfinished()).toEqual({ passkey: "passkey-1", key: KEY });
    expect(Object.keys(JSON.parse(kept()!) as object).sort()).toEqual(["key", "passkey", "v"]);
    // It is not a wallet yet: the first screen does not greet anybody back.
    expect(readSaved()).toBeNull();
  });

  it("goes on after the page was loaded again, with the same passkey and its key", async () => {
    mergenPasskey.createPasskeyWallet.mockRejectedValueOnce(refused("no_prf", made));
    smartPasskey.createSmartWallet.mockRejectedValueOnce(new Error("no test money"));
    expect(await kit.make(create)).toEqual({ ok: false, reason: "failed" });

    const later = await freshPage();
    // It is asked once, which brings back what only an answer has. The key comes from the device.
    mergenPasskey.openPasskeyWallet.mockRejectedValueOnce(
      refused("no_prf", passkeyNamed("passkey-1", null)),
    );
    smartPasskey.createSmartWallet.mockResolvedValue(await smartWith("passkey-1"));
    expect(await later.make(create)).toEqual({ ok: true, value: { address: SMART.address } });
    expect(mergenPasskey.createPasskeyWallet).toHaveBeenCalledTimes(1);
    expect(mergenPasskey.openPasskeyWallet).toHaveBeenCalledWith(
      expect.objectContaining({ credentialId: "passkey-1" }),
    );
    const [{ passkey: used }] = smartPasskey.createSmartWallet.mock.lastCall as [
      { passkey: { credentialId: string; publicKey: Uint8Array } },
    ];
    expect(used.credentialId).toBe("passkey-1");
    expect(used.publicKey).toEqual(KEY);
    // The wallet is there: the device knows it as one, and no longer as unfinished.
    expect(kept()).toBeNull();
    expect(readSaved()).toMatchObject({ passkey: "passkey-1", smart: true });
  });

  it("opens the ordinary kind after a reload, when the passkey gives a secret after all", async () => {
    mergenPasskey.createPasskeyWallet.mockRejectedValueOnce(refused("cancelled", made));
    await kit.make(create);
    const later = await freshPage();
    mergenPasskey.openPasskeyWallet.mockResolvedValueOnce(await walletWith("passkey-1"));
    expect((await later.make(create)).ok).toBe(true);
    expect(mergenPasskey.createPasskeyWallet).toHaveBeenCalledTimes(1);
    expect(kept()).toBeNull();
  });

  it("gets one try after a reload, and is forgotten when it does not answer", async () => {
    mergenPasskey.createPasskeyWallet.mockRejectedValueOnce(refused("cancelled", made));
    await kit.make(create);
    const later = await freshPage();
    // The browser does not say whether the passkey is still there. Nobody is asked for it twice.
    mergenPasskey.openPasskeyWallet.mockRejectedValueOnce(refused("cancelled"));
    expect(await later.make(create)).toEqual({ ok: false, reason: "cancelled" });
    expect(kept()).toBeNull();
    mergenPasskey.createPasskeyWallet.mockResolvedValueOnce(await walletWith("passkey-2"));
    expect((await later.make(create)).ok).toBe(true);
    expect(mergenPasskey.openPasskeyWallet).toHaveBeenCalledTimes(1);
    expect(readSaved()?.passkey).toBe("passkey-2");
  });

  it("is forgotten when its wallet is made, and when Stellar cannot check it", async () => {
    mergenPasskey.createPasskeyWallet.mockRejectedValueOnce(refused("cancelled", made));
    await kit.make(create);
    expect(kept()).not.toBeNull();
    mergenPasskey.openPasskeyWallet.mockResolvedValueOnce(await walletWith("passkey-1"));
    await kit.make(create);
    expect(kept()).toBeNull();

    const next = await freshPage();
    mergenPasskey.createPasskeyWallet.mockRejectedValueOnce(
      refused("no_prf", passkeyNamed("passkey-3", null)),
    );
    smartPasskey.createSmartWallet.mockRejectedValueOnce(refused("unsupported"));
    expect(await next.make(create)).toEqual({ ok: false, reason: "unsupported" });
    expect(kept()).toBeNull();
  });
});

it("forgets an unfinished passkey whose wallet turns out to be there when it is opened", async () => {
  const key = Uint8Array.from({ length: 65 }, (_, i) => (i === 0 ? 4 : i));
  mergenPasskey.createPasskeyWallet.mockRejectedValueOnce(
    refused("cancelled", passkeyNamed("passkey-1", key)),
  );
  await kit.make(create);
  const later = await freshPage();
  // Another passkey is opened: the unfinished one still waits for its try.
  smartPasskey.openEitherWallet.mockResolvedValueOnce(await walletWith("passkey-9"));
  await later.open({ pick: true });
  expect(localStorage.getItem("unfinished")).not.toBeNull();
  // The passkey itself is opened: it has a wallet, so nothing is left to finish.
  smartPasskey.openEitherWallet.mockResolvedValueOnce(await walletWith("passkey-1"));
  await later.open({ pick: true });
  expect(localStorage.getItem("unfinished")).toBeNull();
});
