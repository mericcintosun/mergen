import {
  Address,
  Keypair,
  Networks,
  StrKey,
  authorizeInvocation,
  inspectAuthEntry,
  xdr,
} from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import {
  DirectoryError,
  buildRegisterOperation,
  contractErrorCode,
  latestLedger,
  readDirectory,
  registerInvocation,
  signRegisterVoucher,
  type RegisterVoucher,
} from "./directory";

const RPC_URL = "https://rpc.example";
const CONTRACT = StrKey.encodeContract(new Uint8Array(32).fill(7));
const OTHER_CONTRACT = StrKey.encodeContract(new Uint8Array(32).fill(8));
const IDENTIFIER = "ab".repeat(32);

const attester = Keypair.random();
const owner = Keypair.random();

async function voucherFor(
  over: Partial<Parameters<typeof registerInvocation>[0]> = {},
  signer: Keypair = attester,
): Promise<RegisterVoucher> {
  const fields = {
    contractId: CONTRACT,
    attester: attester.publicKey(),
    identifier: IDENTIFIER,
    owner: owner.publicKey(),
    expiresAt: 1_800_000_000,
    issuedAt: 1_799_990_000,
    ...over,
  };
  const entry = await authorizeInvocation({
    signer,
    validUntilLedgerSeq: 1000,
    invocation: registerInvocation(fields),
    networkPassphrase: Networks.TESTNET,
  });
  return { ...fields, authEntry: entry.toXdr("base64") };
}

const expectation = {
  contractId: CONTRACT,
  attester: attester.publicKey(),
  owner: owner.publicKey(),
};

function symbolEntry(key: string, val: xdr.ScVal): xdr.ScMapEntry {
  return new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val });
}

const u64 = (n: number) => xdr.ScVal.scvU64(BigInt(n));

/** A `Record` as the contract stores it (struct fields are a map sorted by name). */
function recordVal(recordOwner: string, expiresAt = 1_800_000_000): xdr.ScVal {
  return xdr.ScVal.scvMap([
    symbolEntry("discoverable", xdr.ScVal.scvBool(true)),
    symbolEntry("expires_at", u64(expiresAt)),
    symbolEntry("key_version", xdr.ScVal.scvU32(0)),
    symbolEntry("muxed_id", xdr.ScVal.scvVoid()),
    symbolEntry("owner", new Address(recordOwner).toScVal()),
    symbolEntry("owner_since", u64(1_799_000_000)),
    symbolEntry("verified_at", u64(1_799_500_000)),
  ]);
}

/** A `Resolved` value as the contract returns it. */
function resolvedXdr(recordOwner: string): string {
  return xdr.ScVal.scvMap([
    symbolEntry("attester", new Address(attester.publicKey()).toScVal()),
    symbolEntry("record", recordVal(recordOwner)),
  ]).toXdr("base64");
}

type Call = { url: string; body: unknown };

/** A fake RPC. `result` answers every call; `then` answers the calls after the first. */
function fakeRpc(result: unknown, status = 200, then: unknown[] = []) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), body: JSON.parse(String(init?.body)) });
    const answer =
      calls.length === 1 || then.length === 0
        ? result
        : then[Math.min(calls.length - 2, then.length - 1)];
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: answer }), {
      status,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  return { calls, fetchImpl };
}

const cfg = (fetchImpl: typeof fetch) => ({
  rpcUrl: RPC_URL,
  contractId: CONTRACT,
  attester: attester.publicKey(),
  fetch: fetchImpl,
});

describe("contractErrorCode", () => {
  it("reads the contract's error number out of an RPC error text", () => {
    expect(contractErrorCode("HostError: Error(Contract, #100)\n\nEvent log")).toBe(100);
    expect(contractErrorCode("HostError: Error(WasmVm, InvalidAction)")).toBeNull();
    expect(contractErrorCode(undefined)).toBeNull();
  });
});

describe("readDirectory", () => {
  it("returns the live record and sends one simulated call, with the identifier in the body only", async () => {
    const { calls, fetchImpl } = fakeRpc({ results: [{ xdr: resolvedXdr(owner.publicKey()) }] });
    const read = await readDirectory(IDENTIFIER, cfg(fetchImpl));
    expect(read).toEqual({
      status: "found",
      attester: attester.publicKey(),
      record: {
        owner: owner.publicKey(),
        ownerSince: 1_799_000_000,
        verifiedAt: 1_799_500_000,
        expiresAt: 1_800_000_000,
        keyVersion: 0,
        discoverable: true,
      },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(RPC_URL);
    expect(calls[0]!.body).toMatchObject({ method: "simulateTransaction" });
  });

  it("maps the contract's answers to none and conflict", async () => {
    for (const [code, status] of [
      [100, "none"],
      [102, "conflict"],
    ] as const) {
      const { fetchImpl } = fakeRpc({ error: `HostError: Error(Contract, #${code})` });
      expect(await readDirectory(IDENTIFIER, cfg(fetchImpl))).toEqual({ status });
    }
  });

  it("says when an expired record stopped resolving, from the stored record", async () => {
    const expired = { error: "HostError: Error(Contract, #101)" };
    const stored = {
      results: [{ xdr: recordVal(owner.publicKey(), 1_700_000_123).toXdr("base64") }],
    };
    const { calls, fetchImpl } = fakeRpc(expired, 200, [stored]);
    expect(await readDirectory(IDENTIFIER, cfg(fetchImpl))).toEqual({
      status: "expired",
      expiredAt: 1_700_000_123,
    });
    expect(calls).toHaveLength(2);

    // If the stored record cannot be read, the answer is "unavailable", never a guess.
    const broken = fakeRpc(expired, 200, [
      { results: [{ xdr: xdr.ScVal.scvVoid().toXdr("base64") }] },
    ]);
    expect(await readDirectory(IDENTIFIER, cfg(broken.fetchImpl))).toEqual({
      status: "unavailable",
    });
  });

  it("says unavailable, never none, when the answer cannot be trusted", async () => {
    const unknown = fakeRpc({ error: "HostError: Error(Budget, ExceededLimit)" });
    expect(await readDirectory(IDENTIFIER, cfg(unknown.fetchImpl))).toEqual({
      status: "unavailable",
    });
    const garbage = fakeRpc({ results: [{ xdr: "not xdr" }] });
    expect(await readDirectory(IDENTIFIER, cfg(garbage.fetchImpl))).toEqual({
      status: "unavailable",
    });
    const down = fakeRpc({}, 503);
    expect(await readDirectory(IDENTIFIER, cfg(down.fetchImpl))).toEqual({ status: "unavailable" });
    const offline = (async () => {
      throw new TypeError("network");
    }) as typeof fetch;
    expect(await readDirectory(IDENTIFIER, cfg(offline))).toEqual({ status: "unavailable" });
  });

  it("does not call the network for something that is not an identifier", async () => {
    const { calls, fetchImpl } = fakeRpc({});
    expect(await readDirectory("+447700900123", cfg(fetchImpl))).toEqual({ status: "none" });
    expect(calls).toHaveLength(0);
  });

  it("does not return a record whose owner a wallet cannot pay directly", async () => {
    const { fetchImpl } = fakeRpc({ results: [{ xdr: resolvedXdr(CONTRACT) }] });
    expect(await readDirectory(IDENTIFIER, cfg(fetchImpl))).toEqual({ status: "none" });
  });
});

describe("buildRegisterOperation", () => {
  it("accepts the attester's voucher for this owner and keeps the attester's signature", async () => {
    const voucher = await voucherFor();
    const operation = buildRegisterOperation(voucher, expectation);
    const body = operation.body;
    expect(body.type).toBe("invokeHostFunction");
    if (body.type !== "invokeHostFunction") return;
    const auth = body.invokeHostFunctionOp.auth;
    expect(auth).toHaveLength(2);
    expect(inspectAuthEntry(auth[0]!).credentialType).toBe("sourceAccount");
    const signed = inspectAuthEntry(auth[1]!);
    expect(signed.address).toBe(attester.publicKey());
    expect(signed.signed).toBe(true);
    expect(signed.signers[0]?.signatures?.[0]?.publicKey).toBe(attester.publicKey());
  });

  it("refuses a voucher made for another owner, contract, attester or identifier", async () => {
    const stranger = Keypair.random();
    const cases: RegisterVoucher[] = [
      await voucherFor({ owner: stranger.publicKey() }),
      await voucherFor({ contractId: OTHER_CONTRACT }),
      await voucherFor({ attester: stranger.publicKey() }, stranger),
      { ...(await voucherFor()), identifier: "cd".repeat(32) },
      { ...(await voucherFor()), authEntry: "AAAA" },
    ];
    for (const voucher of cases) {
      expect(() => buildRegisterOperation(voucher, expectation)).toThrow(DirectoryError);
    }
  });

  it("refuses a voucher that carries a nested call", async () => {
    const fields = {
      contractId: CONTRACT,
      attester: attester.publicKey(),
      identifier: IDENTIFIER,
      owner: owner.publicKey(),
      expiresAt: 1_800_000_000,
      issuedAt: 1_799_990_000,
    };
    const inner = registerInvocation(fields);
    const nested = new xdr.SorobanAuthorizedInvocation({
      function: inner.function,
      subInvocations: [inner],
    });
    const entry = await authorizeInvocation({
      signer: attester,
      validUntilLedgerSeq: 1000,
      invocation: nested,
      networkPassphrase: Networks.TESTNET,
    });
    const voucher = { ...fields, authEntry: entry.toXdr("base64") };
    expect(() => buildRegisterOperation(voucher, expectation)).toThrow(DirectoryError);
  });
});

describe("signRegisterVoucher", () => {
  it("makes a voucher the owner's side accepts, signed by the attester and dated", async () => {
    const voucher = await signRegisterVoucher({
      attesterSecret: attester.secret(),
      contractId: CONTRACT,
      identifier: IDENTIFIER,
      owner: owner.publicKey(),
      expiresAt: 1_800_000_000,
      issuedAt: 1_799_990_000,
      validUntilLedger: 4321,
    });
    expect(voucher.attester).toBe(attester.publicKey());
    expect(voucher.authEntry).not.toContain(attester.secret());
    expect(() => buildRegisterOperation(voucher, expectation)).not.toThrow();

    const seen = inspectAuthEntry(
      xdr.SorobanAuthorizationEntry.fromXDR(voucher.authEntry, "base64"),
    );
    expect(seen.address).toBe(attester.publicKey());
    expect(seen.signed).toBe(true);
    expect(seen.signatureExpirationLedger).toBe(4321);
  });
});

describe("latestLedger", () => {
  it("reads the ledger number and refuses an answer without one", async () => {
    const ok: typeof fetch = async () =>
      new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { sequence: 987654 } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    await expect(latestLedger({ rpcUrl: RPC_URL, fetch: ok })).resolves.toBe(987654);

    const empty: typeof fetch = async () =>
      new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32601 } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    await expect(latestLedger({ rpcUrl: RPC_URL, fetch: empty })).rejects.toBeInstanceOf(
      DirectoryError,
    );
  });
});
