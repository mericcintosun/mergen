import {
  Address,
  Keypair,
  Networks,
  Account,
  BASE_FEE,
  Operation,
  StrKey,
  TransactionBuilder,
  authorizeInvocation,
  inspectAuthEntry,
  nativeToScVal,
  xdr,
} from "@stellar/stellar-sdk";
import { bytesToHex } from "@mergenpay/core";
import { describe, expect, it } from "vitest";
import { submitSigned, type TransactionGateway } from "./contract-call";
import { MergenError, contractErrorCode } from "./errors";
import {
  buildRegisterOperation,
  latestLedger,
  ledgerClock,
  readDirectory,
  registerArgs,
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
function recordVal(
  recordOwner: string,
  expiresAt = 1_800_000_000,
  over: { discoverable?: boolean; muxedId?: number; mark?: xdr.ScVal } = {},
): xdr.ScVal {
  return xdr.ScVal.scvMap([
    symbolEntry("discoverable", xdr.ScVal.scvBool(over.discoverable ?? true)),
    symbolEntry("expires_at", u64(expiresAt)),
    symbolEntry("key_version", xdr.ScVal.scvU32(0)),
    symbolEntry("mark", over.mark ?? xdr.ScVal.scvU32(4_000_000_000)),
    symbolEntry("mark_since", u64(1_798_000_000)),
    symbolEntry("muxed_id", over.muxedId === undefined ? xdr.ScVal.scvVoid() : u64(over.muxedId)),
    symbolEntry("owner", new Address(recordOwner).toScVal()),
    symbolEntry("owner_since", u64(1_799_000_000)),
    symbolEntry("verified_at", u64(1_799_500_000)),
  ]);
}

/** A `Resolved` value as the contract returns it. */
function resolvedXdr(recordOwner: string, over: Parameters<typeof recordVal>[2] = {}): string {
  return xdr.ScVal.scvMap([
    symbolEntry("attester", new Address(attester.publicKey()).toScVal()),
    symbolEntry("record", recordVal(recordOwner, undefined, over)),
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
        mark: 4_000_000_000,
        markSince: 1_798_000_000,
        expiresAt: 1_800_000_000,
        keyVersion: 0,
        discoverable: true,
        muxedId: null,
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

  it("hands out the record of a link that has ended to a caller that asks for it", async () => {
    const ended = (over: Parameters<typeof recordVal>[2] = {}) => {
      const val = recordVal(owner.publicKey(), 1_700_000_123, over);
      const stored = { results: [{ xdr: val.toXdr("base64") }] };
      const { fetchImpl } = fakeRpc({ error: "HostError: Error(Contract, #101)" }, 200, [stored]);
      return readDirectory(IDENTIFIER, { ...cfg(fetchImpl), includeEnded: true });
    };
    expect(await ended()).toMatchObject({
      status: "expired",
      expiredAt: 1_700_000_123,
      was: { owner: owner.publicKey(), mark: 4_000_000_000, expiresAt: 1_700_000_123 },
    });
    // What may not be shown while the link lasts may not be shown afterwards either.
    for (const over of [{ discoverable: false }, { muxedId: 42 }]) {
      expect(await ended(over), JSON.stringify(over)).toEqual({
        status: "expired",
        expiredAt: 1_700_000_123,
      });
    }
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

  it("takes no record that another attester vouches for than the one it asked for", async () => {
    // Anybody may be an attester. A server that names one of its own, with a wallet of its own,
    // must not be believed: a payment would be held against that attester and pass.
    const named = (by: string) => ({
      results: [
        {
          xdr: xdr.ScVal.scvMap([
            symbolEntry("attester", new Address(by).toScVal()),
            symbolEntry("record", recordVal(owner.publicKey())),
          ]).toXdr("base64"),
        },
      ],
    });
    for (const other of [Keypair.random().publicKey(), CONTRACT]) {
      const { fetchImpl } = fakeRpc(named(other));
      expect(await readDirectory(IDENTIFIER, cfg(fetchImpl))).toEqual({ status: "unavailable" });
    }
    // The same answer is fine for whoever asked for that attester.
    const { fetchImpl } = fakeRpc(named(CONTRACT));
    expect(
      await readDirectory(IDENTIFIER, { ...cfg(fetchImpl), attester: CONTRACT }),
    ).toMatchObject({ status: "found", attester: CONTRACT });
  });

  it("does not call the network for something that is not an identifier", async () => {
    const { calls, fetchImpl } = fakeRpc({});
    expect(await readDirectory("+447700900123", cfg(fetchImpl))).toEqual({ status: "none" });
    expect(calls).toHaveLength(0);
  });

  it("does not return a record that asks not to be found or names a customer of a shared account", async () => {
    for (const over of [{ discoverable: false }, { muxedId: 42 }, { muxedId: 0 }]) {
      const { fetchImpl } = fakeRpc({ results: [{ xdr: resolvedXdr(owner.publicKey(), over) }] });
      expect(await readDirectory(IDENTIFIER, cfg(fetchImpl)), JSON.stringify(over)).toEqual({
        status: "none",
      });
    }
  });

  it("returns a record whose owner is a contract account, such as a smart wallet", async () => {
    const { fetchImpl } = fakeRpc({ results: [{ xdr: resolvedXdr(CONTRACT) }] });
    expect(await readDirectory(IDENTIFIER, cfg(fetchImpl))).toMatchObject({
      status: "found",
      record: { owner: CONTRACT },
    });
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
      expect(() => buildRegisterOperation(voucher, expectation)).toThrow(MergenError);
    }
  });

  /** A voucher whose signed call has one argument changed, while its own fields look right. */
  async function signedWith(change: (args: xdr.ScVal[]) => void): Promise<RegisterVoucher> {
    const honest = await voucherFor();
    const args = registerArgs(honest);
    change(args);
    const entry = await authorizeInvocation({
      signer: attester,
      validUntilLedgerSeq: 1000,
      invocation: new xdr.SorobanAuthorizedInvocation({
        function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
          new xdr.InvokeContractArgs({
            contractAddress: new Address(CONTRACT).toScAddress(),
            functionName: "register",
            args,
          }),
        ),
        subInvocations: [],
      }),
      networkPassphrase: Networks.TESTNET,
    });
    return { ...honest, authEntry: entry.toXdr("base64") };
  }

  it("accepts the signed call only when every argument is the one the voucher names", async () => {
    // The same helper with nothing changed passes, so each refusal below is the argument's.
    const same = await signedWith(() => undefined);
    expect(() => buildRegisterOperation(same, expectation)).not.toThrow();

    const u64Val = (n: number) => nativeToScVal(BigInt(n), { type: "u64" });
    const changes: Array<[string, (args: xdr.ScVal[]) => void]> = [
      ["a muxed id", (args) => (args[3] = u64Val(42))],
      ["a hidden record", (args) => (args[4] = xdr.ScVal.scvBool(false))],
      ["a longer life", (args) => (args[5] = u64Val(1_810_000_000))],
      ["another issue time", (args) => (args[6] = u64Val(1_799_990_001))],
      ["an extra argument", (args) => args.push(xdr.ScVal.scvVoid())],
      ["a missing argument", (args) => args.pop()],
    ];
    for (const [what, change] of changes) {
      const voucher = await signedWith(change);
      expect(() => buildRegisterOperation(voucher, expectation), what).toThrow("bad_voucher");
    }
  });

  it("refuses times that make no sense or a life longer than the contract allows", async () => {
    const day = 86_400;
    for (const [issuedAt, expiresAt] of [
      [1_799_990_000, 1_799_990_000],
      [1_799_990_000, 1_799_000_000],
      [1_799_990_000, 1_799_990_000 + 180 * day + 1],
    ] as const) {
      const voucher = await voucherFor({ issuedAt, expiresAt });
      expect(() => buildRegisterOperation(voucher, expectation)).toThrow("bad_voucher");
    }
    const longest = await voucherFor({ expiresAt: 1_799_990_000 + 180 * day });
    expect(() => buildRegisterOperation(longest, expectation)).not.toThrow();
    const broken = { ...(await voucherFor()), expiresAt: 1.5 };
    expect(() => buildRegisterOperation(broken, expectation)).toThrow("bad_voucher");
  });

  it("refuses a permission the attester did not sign with its own address", async () => {
    const honest = await voucherFor();
    const invocation = registerInvocation(honest);
    const withCredentials = (credentials: xdr.SorobanCredentials) => ({
      ...honest,
      authEntry: new xdr.SorobanAuthorizationEntry({
        credentials,
        rootInvocation: invocation,
      }).toXdr("base64"),
    });
    // "Whoever sends this transaction agrees": that would be the owner, not the attester.
    const bySource = withCredentials(xdr.SorobanCredentials.sorobanCredentialsSourceAccount());
    expect(() => buildRegisterOperation(bySource, expectation)).toThrow("bad_voucher");
    // The right call, signed by somebody else for their own address.
    const stranger = await voucherFor({}, Keypair.random());
    expect(() => buildRegisterOperation(stranger, expectation)).toThrow("bad_voucher");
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
    expect(() => buildRegisterOperation(voucher, expectation)).toThrow(MergenError);
  });
});

describe("a voucher of a contract, which has no key to sign with", () => {
  const TELEGRAM = StrKey.encodeContract(new Uint8Array(32).fill(6));
  const bytes = (length: number) =>
    nativeToScVal(new Uint8Array(length).fill(1), { type: "bytes" });
  /** What the contract looks at stands where a signature would. */
  const evidence = xdr.ScVal.scvMap([
    symbolEntry("digest", bytes(32)),
    symbolEntry("made_at", u64(1_799_990_000)),
    symbolEntry("proof", bytes(9_536)),
    symbolEntry("signature", bytes(256)),
  ]);
  const by = (
    signature: xdr.ScVal,
    over: { address?: string; wallet?: string; signedFor?: string } = {},
  ): RegisterVoucher => {
    const { address = TELEGRAM, wallet = owner.publicKey() } = over;
    const fields = {
      contractId: CONTRACT,
      attester: TELEGRAM,
      identifier: IDENTIFIER,
      owner: wallet,
      expiresAt: 1_800_000_000,
      issuedAt: 1_799_990_000,
    };
    const entry = new xdr.SorobanAuthorizationEntry({
      credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
        new xdr.SorobanAddressCredentials({
          address: new Address(address).toScAddress(),
          nonce: 5n,
          signatureExpirationLedger: 1000,
          signature,
        }),
      ),
      rootInvocation: registerInvocation({ ...fields, owner: over.signedFor ?? wallet }),
    });
    return { ...fields, authEntry: entry.toXdr("base64") };
  };
  const smart = OTHER_CONTRACT;
  const expected = { ...expectation, attester: TELEGRAM };

  it("is taken with the evidence in it, for an account and for a contract account", () => {
    const operation = buildRegisterOperation(by(evidence), expected);
    if (operation.body.type !== "invokeHostFunction") throw new Error("not a call");
    const [, entry] = operation.body.invokeHostFunctionOp.auth;
    // The evidence goes out as it came in: the contract reads every byte of it.
    expect(entry!.toXdr("base64")).toBe(by(evidence).authEntry);
    const forSmart = by(evidence, { wallet: smart });
    expect(() => buildRegisterOperation(forSmart, { ...expected, owner: smart })).not.toThrow();
  });

  it("is refused without evidence, of another contract, or for another wallet", () => {
    for (const [what, voucher] of [
      ["nothing in it", by(xdr.ScVal.scvVoid())],
      ["an empty list in it", by(xdr.ScVal.scvVec([]))],
      ["another contract's", by(evidence, { address: smart })],
      ["for another wallet", by(evidence, { signedFor: smart })],
    ] as const) {
      expect(() => buildRegisterOperation(voucher, expected), what).toThrow("bad_voucher");
    }
    // And one of the number service does not pass for the contract's.
    expect(() => buildRegisterOperation(by(evidence), expectation)).toThrow("bad_voucher");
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
      MergenError,
    );
  });
});

describe("Stellar's own clock", () => {
  const says = (result: unknown): typeof fetch =>
    (async () => Response.json({ jsonrpc: "2.0", id: 1, result })) as typeof fetch;

  it("is when the newest ledger closed, which a server gives as text", async () => {
    const answer = { sequence: 987654, protocolVersion: 30, closeTime: "1798000563" };
    await expect(ledgerClock({ rpcUrl: RPC_URL, fetch: says(answer) })).resolves.toEqual({
      sequence: 987654,
      now: 1_798_000_563,
    });
  });

  it("is never made up: a server that does not tell the time is of no use", async () => {
    for (const closeTime of [undefined, null, "", "soon", "0", "1798000563.5"]) {
      const fetchImpl = says({ sequence: 987654, closeTime });
      await expect(ledgerClock({ rpcUrl: RPC_URL, fetch: fetchImpl })).rejects.toMatchObject({
        reason: "unavailable",
      });
    }
  });
});

describe("submitSigned", () => {
  const END = 1_800_000_090;

  function signedPayment() {
    const tx = new TransactionBuilder(new Account(owner.publicKey(), "1"), {
      fee: BASE_FEE,
      networkPassphrase: Networks.TESTNET,
      timebounds: { minTime: 0, maxTime: END },
    })
      .addOperation(Operation.bumpSequence({ bumpTo: "0" }))
      .build();
    tx.sign(owner);
    return tx;
  }

  /**
   * A network that answers from two scripts, one answer per request; the last one repeats.
   * "lost" is a request whose answer never came. The clock moves with the pauses.
   */
  function network(script: {
    send: string[];
    status: Array<[string, number] | "lost">;
    /** What the clock says at first. */
    from?: number;
  }) {
    let clock = script.from ?? END - 90;
    const asked = { send: 0, status: 0 };
    const next = <T>(list: T[], n: number) => list[Math.min(n, list.length - 1)]!;
    const gateway: TransactionGateway = {
      send: async () => {
        const answer = next(script.send, asked.send++);
        if (answer === "lost") throw new TypeError("the connection dropped");
        return { status: answer };
      },
      status: async () => {
        const answer = next(script.status, asked.status++);
        if (answer === "lost") throw new TypeError("the connection dropped");
        return { status: answer[0], ledgerTime: answer[1] };
      },
    };
    const pause = async (ms: number) => {
      clock += ms / 1000;
    };
    return { asked, submit: () => submitSigned(RPC_URL, tx, { gateway, pause, now: () => clock }) };
  }
  const tx = signedPayment();
  const hash = bytesToHex(tx.hash());
  const before = END - 60;

  it("answers with the hash once a ledger has taken it", async () => {
    const net = network({
      send: ["PENDING"],
      status: [
        ["NOT_FOUND", before],
        ["SUCCESS", before],
      ],
    });
    await expect(net.submit()).resolves.toEqual({ hash });
    expect(net.asked).toEqual({ send: 1, status: 2 });
  });

  it("says failed only for a call that a ledger took", async () => {
    const net = network({ send: ["PENDING"], status: [["FAILED", before]] });
    await expect(net.submit()).rejects.toMatchObject({ reason: "failed", hash });
  });

  it("says at once when the network refuses the transaction", async () => {
    const net = network({ send: ["ERROR"], status: [["NOT_FOUND", before]] });
    await expect(net.submit()).rejects.toMatchObject({ reason: "not_included", hash });
    // One look, in case an earlier call handed it over.
    expect(net.asked).toEqual({ send: 1, status: 1 });
  });

  it("finds a transaction that arrived although the answer was lost", async () => {
    // The second attempt is refused because the first one is already in a ledger.
    const net = network({ send: ["lost", "ERROR"], status: ["lost", ["SUCCESS", before]] });
    await expect(net.submit()).resolves.toEqual({ hash });
  });

  it("does not call one lost that an earlier call handed over, when nobody can say", async () => {
    // Too late for a ledger by now, so it is refused. Whether one took it in time is another matter.
    const sent = { send: ["ERROR"], from: END + 60 };
    const found = network({ ...sent, status: ["lost", ["SUCCESS", END + 60]] });
    await expect(found.submit()).resolves.toEqual({ hash });
    const never = network({ ...sent, status: ["lost", ["NOT_FOUND", END + 60]] });
    await expect(never.submit()).rejects.toMatchObject({ reason: "not_included", hash });
    const offline = network({ ...sent, status: ["lost"] });
    await expect(offline.submit()).rejects.toMatchObject({ reason: "timeout", hash });
    expect(offline.asked).toEqual({ send: 1, status: 2 });
  });

  it("keeps asking until no ledger can take it any more", async () => {
    const net = network({
      send: ["PENDING"],
      status: [
        ...Array(60).fill(["NOT_FOUND", before]),
        ["NOT_FOUND", END],
        ["NOT_FOUND", END + 1],
      ],
    });
    await expect(net.submit()).rejects.toMatchObject({ reason: "not_included", hash });
    expect(net.asked.status).toBe(62);
  });

  it("hands a transaction over again while no ledger has it", async () => {
    // The network forgets one that it could not place. Half a second between two looks.
    const net = network({
      send: ["PENDING", "lost", "ERROR"],
      status: [...Array(60).fill(["NOT_FOUND", before]), ["SUCCESS", before]],
    });
    await expect(net.submit()).resolves.toEqual({ hash });
    expect(net.asked).toEqual({ send: 3, status: 61 });
  });

  it("says it does not know when the network never answers", async () => {
    const net = network({ send: ["lost"], status: ["lost"] });
    await expect(net.submit()).rejects.toMatchObject({ reason: "timeout", hash });
  });

  it("says unavailable when the network was too busy to take it", async () => {
    const net = network({ send: ["TRY_AGAIN_LATER"], status: [["NOT_FOUND", before]] });
    await expect(net.submit()).rejects.toMatchObject({ reason: "unavailable", hash: null });
    expect(net.asked).toEqual({ send: 4, status: 1 });
  });
});
