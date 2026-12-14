import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { identifierForNumber, TEST_KEY } from "@mergen/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { claimDemoNumber, revokeDemoNumber } from "./claim";
import * as directoryModule from "./directory";
import { DirectoryError } from "./contract-call";
import { signRegisterVoucher, type DirectoryRead } from "./directory";

// What linking and unlinking report once a transaction exists. The network step is replaced:
// submitSigned has its own tests, and the whole path runs on testnet in scripts/chain-proof.mjs.
// Fictional demo numbers only (+44 7700 900 xxx).

vi.mock("./directory", async (original) => ({
  ...(await original<typeof directoryModule>()),
  registerInDirectory: vi.fn(),
  revokeInDirectory: vi.fn(),
  readDirectory: vi.fn(),
}));
const register = vi.mocked(directoryModule.registerInDirectory);
const revoke = vi.mocked(directoryModule.revokeInDirectory);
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
  },
});

/** A number service that always offers the same number, with an honest voucher. */
async function claim() {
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
      record: { identifier: IDENTIFIER, claimedAt: "2027-01-15T05:13:25.000Z" },
    });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("waits for a reader that is a ledger behind", async () => {
    register.mockResolvedValue({ hash: HASH });
    read.mockResolvedValueOnce({ status: "none" }).mockResolvedValue(found(owner.publicKey()));
    expect(await claim()).toMatchObject({ ok: true, hash: HASH });
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("is never reported as failed when it cannot be read back", async () => {
    register.mockResolvedValue({ hash: HASH });
    read.mockResolvedValue({ status: "unavailable" });
    expect(await claim()).toMatchObject({
      ok: true,
      number: NUMBER,
      hash: HASH,
      record: {
        identifier: IDENTIFIER,
        owner: owner.publicKey(),
        expiresAt: new Date(EXPIRES * 1000).toISOString(),
        store: "stellar",
      },
    });
  });
});

describe("a link whose outcome is not known", () => {
  it("comes back with the number and the identifier, so it can be looked up", async () => {
    register.mockRejectedValue(new DirectoryError("timeout", null, HASH));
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
      register.mockRejectedValue(new DirectoryError(reason));
      expect(await claim()).toEqual({ ok: false, error: reason });
    }
    for (const reason of ["failed", "not_included", "unavailable"] as const) {
      register.mockRejectedValue(new DirectoryError(reason));
      expect(await claim()).toEqual({ ok: false, error: "unavailable" });
    }
  });

  it("asks for another number when somebody else linked the offered one first", async () => {
    register.mockRejectedValue(new DirectoryError("taken", 108));
    expect(await claim()).toEqual({ ok: false, error: "pool_exhausted" });
    expect(register).toHaveBeenCalledTimes(3);
  });
});

describe("an unlink", () => {
  const unlink = () =>
    revokeDemoNumber({
      attesterUrl: "https://numbers.example",
      owner,
      identifier: IDENTIFIER,
      directory,
    });

  it("says what happened, and says so when it does not know", async () => {
    revoke.mockResolvedValue({ hash: HASH });
    expect(await unlink()).toMatchObject({ ok: true, hash: HASH });

    revoke.mockRejectedValue(new DirectoryError("timeout", null, HASH));
    expect(await unlink()).toEqual({ ok: false, error: "timeout", hash: HASH });

    for (const [reason, error] of [
      ["not_found", "not_found"],
      ["not_authorized", "not_owner"],
      ["declined", "declined"],
      ["not_included", "unavailable"],
    ] as const) {
      revoke.mockRejectedValue(new DirectoryError(reason));
      expect(await unlink()).toEqual({ ok: false, error });
    }
  });
});
