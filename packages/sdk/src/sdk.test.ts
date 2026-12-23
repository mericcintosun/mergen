import {
  TEST_KEY,
  claimMessage,
  evaluate,
  hexToBytes,
  bytesToHex,
  identifierForNumber,
  randomScalar,
  revokeMessage,
  type RecordView,
} from "@mergenpay/core";
import { Account, Horizon, Keypair, StrKey, type Transaction } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  FundingError,
  claimDemoNumber,
  createGuestKeys,
  explorerUrl,
  isAccountId,
  resolvePhone,
  revokeDemoNumber,
  toFederationAddress,
  verifyOwnerSignature,
} from "./index";

// Fictional numbers only (+44 7700 900 000-999).
const NUMBER = "+447700900214";
const DIGITS = "7700900214";
const ATTESTER = "http://attester.test";
const PEPPER = "http://pepper.test";

type Call = { url: string; method: string; body: string };
type Handler = (call: Call) => Response | Promise<Response>;

function mockFetch(handler: Handler) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call = {
      url: String(input),
      method: init?.method ?? "GET",
      body: String(init?.body ?? ""),
    };
    calls.push(call);
    return handler(call);
  }) as typeof fetch;
  return { fetch: fetchImpl, calls };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function recordFor(identifier: string, owner = Keypair.random().publicKey()): RecordView {
  const now = new Date().toISOString();
  return {
    identifier,
    owner,
    source: "demo",
    claimedAt: now,
    ownerSince: now,
    expiresAt: now,
    mark: 7,
    markSince: now,
    store: "stand-in",
    identifierMode: "bls-test-key",
  };
}

const ID = identifierForNumber(NUMBER, TEST_KEY.secretKey, TEST_KEY.keyVersion);

/** A fake blind evaluator plus record store that hold one record. */
function blindServices(opts: { sk?: bigint; record?: RecordView } = {}) {
  const record = opts.record ?? recordFor(ID);
  return mockFetch(({ url, body }) => {
    if (url === `${PEPPER}/v1/evaluate`) {
      const req = JSON.parse(body) as { keyVersion: number; blinded: string };
      const evaluated = evaluate(hexToBytes(req.blinded), opts.sk ?? TEST_KEY.secretKey);
      return json(200, { evaluated: bytesToHex(evaluated) });
    }
    if (url === `${ATTESTER}/v1/records/${record.identifier}`)
      return json(200, { status: "found", record });
    if (url.startsWith(`${ATTESTER}/v1/records/`)) return json(200, { status: "none" });
    return json(404, { error: "not_found" });
  });
}

describe("resolvePhone, blind path", () => {
  it("finds the record without sending the number", async () => {
    const svc = blindServices();
    const r = await resolvePhone("+44 7700 900 214", {
      attesterUrl: ATTESTER,
      pepperUrl: PEPPER,
      fetch: svc.fetch,
    });
    expect(r.status).toBe("found");
    if (r.status !== "found") return;
    expect(r.path).toBe("blind");
    expect(r.e164).toBe(NUMBER);
    expect(r.record.identifier).toBe(ID);
    expect(r.destination).toBe(r.record.owner);
    expect(svc.calls.map((c) => c.url)).toEqual([
      `${PEPPER}/v1/evaluate`,
      `${ATTESTER}/v1/records/${ID}`,
    ]);
    for (const c of svc.calls) {
      expect(c.url).not.toContain(DIGITS);
      expect(c.body).not.toContain(DIGITS);
    }
  });

  it("rejects an answer made with the wrong key and does not fall back to the server path", async () => {
    const svc = blindServices({ sk: randomScalar() });
    const r = await resolvePhone(NUMBER, {
      attesterUrl: ATTESTER,
      pepperUrl: PEPPER,
      fetch: svc.fetch,
    });
    expect(r).toEqual({ status: "unavailable" });
    expect(svc.calls.map((c) => c.url)).toEqual([`${PEPPER}/v1/evaluate`]);
  });

  it("rejects a record for a different identifier", async () => {
    const other = recordFor(identifierForNumber("+447700900215", TEST_KEY.secretKey, 0));
    const svc = mockFetch(({ url, body }) => {
      if (url.endsWith("/v1/evaluate")) {
        const req = JSON.parse(body) as { blinded: string };
        return json(200, {
          evaluated: bytesToHex(evaluate(hexToBytes(req.blinded), TEST_KEY.secretKey)),
        });
      }
      return json(200, { status: "found", record: other });
    });
    const r = await resolvePhone(NUMBER, {
      attesterUrl: ATTESTER,
      pepperUrl: PEPPER,
      fetch: svc.fetch,
    });
    expect(r).toEqual({ status: "unavailable" });
  });

  it("maps a missing record, an identity point and a rate limit", async () => {
    const none = blindServices({ record: recordFor("0".repeat(64)) });
    expect(
      await resolvePhone(NUMBER, { attesterUrl: ATTESTER, pepperUrl: PEPPER, fetch: none.fetch }),
    ).toEqual({
      status: "none",
      path: "blind",
    });

    const identity = mockFetch(() => json(200, { evaluated: `c0${"00".repeat(47)}` }));
    expect(
      await resolvePhone(NUMBER, {
        attesterUrl: ATTESTER,
        pepperUrl: PEPPER,
        fetch: identity.fetch,
      }),
    ).toEqual({
      status: "unavailable",
    });

    const limited = mockFetch(() => json(429, { error: "rate_limited", retryAfter: 12 }));
    expect(
      await resolvePhone(NUMBER, {
        attesterUrl: ATTESTER,
        pepperUrl: PEPPER,
        fetch: limited.fetch,
      }),
    ).toEqual({
      status: "rate_limited",
      retryAfter: 12,
    });
  });
});

describe("resolvePhone, server path", () => {
  it("posts the number and maps found", async () => {
    const record = recordFor(ID);
    const svc = mockFetch(() => json(200, { status: "found", record }));
    const r = await resolvePhone(NUMBER, { attesterUrl: `${ATTESTER}/`, fetch: svc.fetch });
    expect(r).toMatchObject({
      status: "found",
      path: "server",
      e164: NUMBER,
      destination: record.owner,
    });
    expect(svc.calls[0]).toMatchObject({ url: `${ATTESTER}/v1/lookup`, method: "POST" });
    expect(JSON.parse(svc.calls[0]!.body)).toEqual({ number: NUMBER });
  });

  it("treats an empty pepperUrl as the server path", async () => {
    const svc = mockFetch(() => json(200, { status: "none" }));
    expect(
      await resolvePhone(NUMBER, { attesterUrl: ATTESTER, pepperUrl: "", fetch: svc.fetch }),
    ).toEqual({
      status: "none",
      path: "server",
    });
  });

  it("maps expired, rate limited, invalid and failures", async () => {
    const at = "2026-12-11T00:00:00.000Z";
    const cases: [Response | Error, unknown][] = [
      [
        json(200, { status: "expired", expiredAt: at }),
        { status: "expired", path: "server", expiredAt: at },
      ],
      [json(200, { status: "conflict" }), { status: "conflict", path: "server" }],
      [
        json(429, { error: "rate_limited", retryAfter: 5 }),
        { status: "rate_limited", retryAfter: 5 },
      ],
      [json(400, { error: "invalid_number" }), { status: "invalid", path: "server" }],
      [json(503, { error: "unavailable" }), { status: "unavailable" }],
      [json(200, { status: "found", record: { owner: "nope" } }), { status: "unavailable" }],
      [new Response("not json", { status: 200 }), { status: "unavailable" }],
      [new TypeError("network down"), { status: "unavailable" }],
    ];
    for (const [answer, expected] of cases) {
      const svc = mockFetch(() => {
        if (answer instanceof Error) throw answer;
        return answer;
      });
      expect(await resolvePhone(NUMBER, { attesterUrl: ATTESTER, fetch: svc.fetch })).toEqual(
        expected,
      );
    }
  });

  it("returns invalid for a short number without any request", async () => {
    const svc = mockFetch(() => json(500, {}));
    expect(await resolvePhone("+4477009", { attesterUrl: ATTESTER, fetch: svc.fetch })).toEqual({
      status: "invalid",
      path: "server",
    });
    expect(
      await resolvePhone("+4477009", {
        attesterUrl: ATTESTER,
        pepperUrl: PEPPER,
        fetch: svc.fetch,
      }),
    ).toEqual({
      status: "invalid",
      path: "blind",
    });
    expect(svc.calls).toHaveLength(0);
  });
});

describe("claim and revoke", () => {
  it("signs claimMessage with the owner key", async () => {
    const owner = Keypair.random();
    const record = recordFor(ID, owner.publicKey());
    const svc = mockFetch(({ body }) => {
      const req = JSON.parse(body) as { owner: string; ts: number; sig: string };
      const ok = verifyOwnerSignature(req.owner, claimMessage(req.owner, req.ts), req.sig);
      return ok ? json(201, { number: NUMBER, record }) : json(401, { error: "bad_signature" });
    });
    const r = await claimDemoNumber({ attesterUrl: ATTESTER, owner, fetch: svc.fetch });
    expect(r).toEqual({ ok: true, number: NUMBER, record });
    expect(svc.calls[0]!.url).toBe(`${ATTESTER}/v1/demo/claim`);
    const sent = JSON.parse(svc.calls[0]!.body) as { ts: number };
    expect(Math.abs(sent.ts - Date.now() / 1000)).toBeLessThan(5);
  });

  it("hands on no attester that the stand-in store names", async () => {
    // That store has no attesters. A name in its answer could be handed on to a real payment.
    const owner = Keypair.random();
    const record = recordFor(ID, owner.publicKey());
    const named = { ...record, attester: Keypair.random().publicKey() };
    const svc = mockFetch(() => json(201, { number: NUMBER, record: named }));
    const r = await claimDemoNumber({ attesterUrl: ATTESTER, owner, fetch: svc.fetch });
    expect(r).toStrictEqual({ ok: true, number: NUMBER, record });
  });

  it("maps claim errors", async () => {
    const owner = Keypair.random();
    const cases: [Response, unknown][] = [
      [json(401, { error: "bad_signature" }), { ok: false, error: "bad_signature" }],
      [json(409, { error: "pool_exhausted" }), { ok: false, error: "pool_exhausted" }],
      [
        json(429, { error: "rate_limited", retryAfter: 9 }),
        { ok: false, error: "rate_limited", retryAfter: 9 },
      ],
      [json(500, {}), { ok: false, error: "unavailable" }],
    ];
    for (const [answer, expected] of cases) {
      const svc = mockFetch(() => answer);
      expect(await claimDemoNumber({ attesterUrl: ATTESTER, owner, fetch: svc.fetch })).toEqual(
        expected,
      );
    }
  });

  it("signs revokeMessage and maps the answers", async () => {
    const owner = Keypair.random();
    const revokedAt = new Date().toISOString();
    const svc = mockFetch(({ body }) => {
      const req = JSON.parse(body) as {
        identifier: string;
        owner: string;
        ts: number;
        sig: string;
      };
      const ok = verifyOwnerSignature(
        req.owner,
        revokeMessage(req.identifier, req.owner, req.ts),
        req.sig,
      );
      return ok
        ? json(200, { revoked: true, identifier: req.identifier, revokedAt })
        : json(401, {});
    });
    expect(
      await revokeDemoNumber({ attesterUrl: ATTESTER, owner, identifier: ID, fetch: svc.fetch }),
    ).toEqual({
      ok: true,
      revokedAt,
    });
    for (const [status, error] of [
      [403, "not_owner"],
      [404, "not_found"],
      [401, "bad_signature"],
      [502, "unavailable"],
    ] as const) {
      const s = mockFetch(() => json(status, { error }));
      expect(
        await revokeDemoNumber({ attesterUrl: ATTESTER, owner, identifier: ID, fetch: s.fetch }),
      ).toEqual({
        ok: false,
        error,
      });
    }
  });

  it("rejects a signature from another key", () => {
    const a = Keypair.random();
    const b = Keypair.random();
    const msg = claimMessage(a.publicKey(), 1);
    const sig = btoa(String.fromCharCode(...b.sign(new TextEncoder().encode(msg))));
    expect(verifyOwnerSignature(a.publicKey(), msg, sig)).toBe(false);
    expect(verifyOwnerSignature("not-an-address", msg, sig)).toBe(false);
    expect(verifyOwnerSignature(a.publicKey(), msg, "%%%")).toBe(false);
  });
});

describe("helpers", () => {
  it("formats addresses and links", () => {
    expect(toFederationAddress(NUMBER, "sandbox.localhost")).toBe(
      "+447700900214*sandbox.localhost",
    );
    expect(explorerUrl("https://stellar.expert/explorer/testnet/", "tx", "abc")).toBe(
      "https://stellar.expert/explorer/testnet/tx/abc",
    );
    expect(isAccountId(Keypair.random().publicKey())).toBe(true);
    expect(isAccountId("not-an-address")).toBe(false);
  });

  it("createGuestKeys reports a funding failure only after looking at the account", async () => {
    const svc = mockFetch(() => json(500, {}));
    await expect(
      createGuestKeys({
        horizonUrl: "http://horizon.test",
        friendbotUrl: "http://friendbot.test",
        fundProxyUrl: ATTESTER,
        fetch: svc.fetch,
      }),
    ).rejects.toBeInstanceOf(FundingError);
    expect(svc.calls.map((c) => c.url.split("?")[0]!.replace(/G[A-Z2-7]{55}$/, "G…"))).toEqual([
      "http://friendbot.test/",
      "http://horizon.test/accounts/G…",
      `${ATTESTER}/v1/dev/fund`,
      "http://horizon.test/accounts/G…",
    ]);
  });

  it("createGuestKeys counts test money that arrived although the answer did not", async () => {
    const svc = mockFetch(({ url }) => {
      if (url.startsWith("http://friendbot.test")) throw new TypeError("the connection dropped");
      const id = url.split("/accounts/")[1];
      return id ? json(200, { id }) : json(500, {});
    });
    const failure = await createGuestKeys({
      horizonUrl: "http://horizon.test",
      friendbotUrl: "http://friendbot.test",
      fundProxyUrl: ATTESTER,
      fetch: svc.fetch,
    }).catch((err: unknown) => err);
    // It went on to the next step, which has no server here. The faucet is not the failure,
    // and nobody was asked to fund the account a second time.
    expect(failure).toMatchObject({ name: "FundingError", stage: "create_account" });
    expect(svc.calls.some((c) => c.url.includes("/v1/dev/fund"))).toBe(false);
  });

  describe("the payer's test dollars", () => {
    const DOLLARS = {
      code: "USDC",
      contractId: StrKey.encodeContract(new Uint8Array(32).fill(4)),
      issuer: Keypair.random().publicKey(),
    };
    const svc = () => mockFetch(() => json(200, {}));
    const run = (fetchImpl: typeof fetch) =>
      createGuestKeys({
        horizonUrl: "http://horizon.test",
        friendbotUrl: "http://friendbot.test",
        dollars: DOLLARS,
        fetch: fetchImpl,
      });
    /** Testnet's market, and what the network says to each transaction it is given. */
    function market(offers: Array<{ destination_amount: string; path: unknown[] }>, refusals = 0) {
      const sent: Transaction[] = [];
      vi.spyOn(Horizon.Server.prototype, "loadAccount").mockImplementation(
        async (id) => new Account(id, String(7 + sent.length)) as never,
      );
      vi.spyOn(Horizon.Server.prototype, "strictSendPaths").mockReturnValue({
        call: async () => ({ records: offers }),
      } as never);
      vi.spyOn(Horizon.Server.prototype, "submitTransaction").mockImplementation(async (tx) => {
        sent.push(tx as Transaction);
        if (sent.length <= refusals) {
          const extras = { result_codes: { transaction: "tx_failed", operations: ["op_x"] } };
          throw Object.assign(new Error("400"), { response: { status: 400, data: { extras } } });
        }
        return { successful: true, hash: `hash-${sent.length}`, ledger: 1 } as never;
      });
      return sent;
    }
    const kinds = (tx: Transaction | undefined) => tx?.operations.map((o) => o.type);
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("come from testnet's market, at the best offer, in the one funding transaction", async () => {
      const through = {
        asset_type: "credit_alphanum4",
        asset_code: "AQUA",
        asset_issuer: DOLLARS.issuer,
      };
      const sent = market([
        { destination_amount: "400.0000000", path: [] },
        { destination_amount: "590.0000000", path: [through] },
      ]);
      const keys = await run(svc().fetch);
      expect(keys).toMatchObject({ dollars: true, fundingHash: "hash-1" });
      expect(sent).toHaveLength(1);
      expect(kinds(sent[0])).toEqual(["createAccount", "changeTrust", "pathPaymentStrictSend"]);
      expect(sent[0]!.operations[2]).toMatchObject({
        destination: keys.payer.publicKey(),
        sendAmount: "250.0000000",
        destMin: "560.5000000",
      });
    });

    it("are left out when nobody is selling, or when the market moved away", async () => {
      const quiet = market([]);
      expect(await run(svc().fetch)).toMatchObject({ dollars: false, fundingHash: "hash-1" });
      expect(kinds(quiet[0])).toEqual(["createAccount"]);
      vi.restoreAllMocks();

      // The trade is refused, so nothing in that transaction happened: the wallets are made
      // without it.
      const moved = market([{ destination_amount: "400.0000000", path: [] }], 1);
      expect(await run(svc().fetch)).toMatchObject({ dollars: false, fundingHash: "hash-2" });
      expect(moved.map(kinds)).toEqual([
        ["createAccount", "changeTrust", "pathPaymentStrictSend"],
        ["createAccount"],
      ]);
    });
  });
});
