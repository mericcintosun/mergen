import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { identifierForNumber, TEST_KEY } from "@mergenpay/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { claimDemoNumber, revokeNumber } from "./claim";
import * as ownerModule from "./contract-owner";
import * as directoryModule from "./directory";
import { MergenError } from "./errors";
import { signRegisterVoucher, type DirectoryRead } from "./directory";

// What linking and unlinking report once a transaction exists. The network step is replaced:
// submitSigned has its own tests, and the whole path runs on testnet in scripts/chain-proof.mjs.
// Fictional demo numbers only (+44 7700 900 xxx).

vi.mock("./directory", async (original) => ({
  ...(await original<typeof directoryModule>()),
  registerInDirectory: vi.fn(),
  readDirectory: vi.fn(),
}));
vi.mock("./contract-owner", async (original) => ({
  ...(await original<typeof ownerModule>()),
  sendAs: vi.fn(),
}));
const register = vi.mocked(directoryModule.registerInDirectory);
const revoke = vi.mocked(ownerModule.sendAs);
const read = vi.mocked(directoryModule.readDirectory);

const CONTRACT = StrKey.encodeContract(new Uint8Array(32).fill(7));
const NUMBER = "+447700900214";
const IDENTIFIER = identifierForNumber(
  NUMBER,
  TEST_KEY.secretKey,
  TEST_KEY.keyVersion,
  "bls-test-key",
);
const ISSUED = 1_799_990_000;
const EXPIRES = 1_800_000_000;
const HASH = "ab".repeat(32);

const attester = Keypair.random();
const owner = Keypair.random();
const directory = {
  rpcUrl: "http://127.0.0.1:9",
  contractId: CONTRACT,
  attester: attester.publicKey(),
};

const found = (recordOwner: string): DirectoryRead => ({
  status: "found",
  attester: attester.publicKey(),
  record: {
    owner: recordOwner,
    ownerSince: ISSUED + 5,
    verifiedAt: ISSUED + 5,
    expiresAt: EXPIRES,
    keyVersion: 0,
    discoverable: true,
    muxedId: null,
    mark: 46 << 7,
    markSince: ISSUED + 5,
  },
});

/** A number service that always offers the same number, with an honest voucher. */
async function claim(over: Partial<Parameters<typeof claimDemoNumber>[0]> = {}) {
  const voucher = await signRegisterVoucher({
    attesterSecret: attester.secret(),
    contractId: CONTRACT,
    identifier: IDENTIFIER,
    owner: owner.publicKey(),
    expiresAt: EXPIRES,
    issuedAt: ISSUED,
    validUntilLedger: 1000,
  });
  const service = (async () =>
    new Response(JSON.stringify({ number: NUMBER, voucher }), { status: 201 })) as typeof fetch;
  const result = claimDemoNumber({
    attesterUrl: "https://numbers.example",
    owner,
    directory,
    fetch: service,
    ...over,
  });
  await vi.runAllTimersAsync();
  return result;
}

beforeEach(() => {
  vi.useFakeTimers();
  register.mockReset();
  revoke.mockReset();
  read.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("a link that reached Stellar", () => {
  it("is reported as Stellar holds it", async () => {
    register.mockResolvedValue({ hash: HASH });
    read.mockResolvedValue(found(owner.publicKey()));
    expect(await claim()).toMatchObject({
      ok: true,
      number: NUMBER,
      hash: HASH,
      record: {
        identifier: IDENTIFIER,
        claimedAt: "2027-01-15T05:13:25.000Z",
        mark: 46 << 7,
        markSince: "2027-01-15T05:13:25.000Z",
      },
    });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("waits for a reader that is a ledger behind", async () => {
    register.mockResolvedValue({ hash: HASH });
    read.mockResolvedValueOnce({ status: "none" }).mockResolvedValue(found(owner.publicKey()));
    expect(await claim()).toMatchObject({ ok: true, hash: HASH });
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("is told from the record that was there before, when somebody links their number again", async () => {
    register.mockResolvedValue({ hash: HASH });
    const now = found(owner.publicKey());
    const old = structuredClone(now);
    if (old.status === "found") old.record.expiresAt = ISSUED + 86_400;
    read.mockResolvedValueOnce(old).mockResolvedValueOnce(old).mockResolvedValue(now);
    expect(await claim()).toMatchObject({
      ok: true,
      record: { expiresAt: new Date(EXPIRES * 1000).toISOString() },
    });
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("is never made up: without a reading there is no mark, so it says where to look", async () => {
    register.mockResolvedValue({ hash: HASH });
    read.mockResolvedValue({ status: "unavailable" });
    expect(await claim()).toEqual({
      ok: false,
      error: "timeout",
      number: NUMBER,
      identifier: IDENTIFIER,
      hash: HASH,
    });
    expect(read.mock.calls.length).toBeGreaterThan(5);
  });

  it("shows its number as soon as the voucher is checked, before the link is sent", async () => {
    const order: string[] = [];
    register.mockImplementation(async () => {
      order.push("sent");
      return { hash: HASH };
    });
    read.mockResolvedValue(found(owner.publicKey()));
    await claim({ onNumber: (number) => order.push(number) });
    expect(order).toEqual([NUMBER, "sent"]);
  });
});

describe("a link whose outcome is not known", () => {
  it("comes back with the number and the identifier, so it can be looked up", async () => {
    register.mockRejectedValue(new MergenError("timeout", null, HASH));
    expect(await claim()).toEqual({
      ok: false,
      error: "timeout",
      number: NUMBER,
      identifier: IDENTIFIER,
      hash: HASH,
    });
    // It did not go on to ask for a second number.
    expect(register).toHaveBeenCalledTimes(1);
  });
});

describe("a link that did not happen", () => {
  it("says why, when the reason is not the network", async () => {
    for (const reason of ["declined", "bad_voucher"] as const) {
      register.mockRejectedValue(new MergenError(reason));
      expect(await claim()).toEqual({ ok: false, error: reason });
    }
    for (const reason of ["failed", "not_included", "unavailable"] as const) {
      register.mockRejectedValue(new MergenError(reason));
      expect(await claim()).toEqual({ ok: false, error: "unavailable" });
    }
  });

  it("tells a permission that Stellar does not accept from a wallet that says no", async () => {
    const refused = (refusedBy: string) =>
      register.mockRejectedValue(new MergenError("declined", null, null, { refusedBy }));
    refused(attester.publicKey());
    expect(await claim()).toEqual({ ok: false, error: "bad_voucher" });
    refused(owner.publicKey());
    expect(await claim()).toEqual({ ok: false, error: "declined" });
  });

  it("asks for another number when somebody else linked the offered one first", async () => {
    register.mockRejectedValue(new MergenError("taken", 108));
    expect(await claim()).toEqual({ ok: false, error: "pool_exhausted" });
    expect(register).toHaveBeenCalledTimes(3);
  });

  it("does not try another number when one number was asked for", async () => {
    register.mockRejectedValue(new MergenError("taken", 108));
    expect(await claim({ number: NUMBER })).toEqual({ ok: false, error: "taken" });
    expect(register).toHaveBeenCalledTimes(1);
    // And a service that offers another one than the one that was asked for is not followed.
    expect(await claim({ number: "+447700900215" })).toEqual({ ok: false, error: "bad_voucher" });
  });
});

describe("an unlink", () => {
  const unlink = () =>
    revokeNumber({
      attesterUrl: "https://numbers.example",
      owner,
      identifier: IDENTIFIER,
      directory,
    });

  it("says what happened, and says so when it does not know", async () => {
    revoke.mockResolvedValue({ hash: HASH });
    expect(await unlink()).toMatchObject({ ok: true, hash: HASH });

    revoke.mockRejectedValue(new MergenError("timeout", null, HASH));
    expect(await unlink()).toEqual({ ok: false, error: "timeout", hash: HASH });

    for (const [reason, error] of [
      ["not_found", "not_found"],
      ["not_authorized", "not_owner"],
      ["declined", "declined"],
      ["not_included", "unavailable"],
    ] as const) {
      revoke.mockRejectedValue(new MergenError(reason));
      expect(await unlink()).toEqual({ ok: false, error });
    }
  });
});
