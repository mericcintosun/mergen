import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { identifierForNumber, TEST_KEY } from "@mergen/core";
import { describe, expect, it } from "vitest";
import { claimDemoNumber, revokeDemoNumber } from "./claim";
import { signRegisterVoucher, type RegisterVoucher } from "./directory";

// Linking with records on Stellar: what the SDK refuses before anything is sent to the
// network. The full path (voucher, transaction, read back) runs against Stellar testnet in
// scripts/chain-proof.mjs and in the web app's end-to-end trail.
// Fictional demo numbers only (+44 7700 900 xxx).

const ATTESTER_URL = "https://numbers.example";
const CONTRACT = StrKey.encodeContract(new Uint8Array(32).fill(7));
const OTHER_CONTRACT = StrKey.encodeContract(new Uint8Array(32).fill(8));
const NUMBER = "+447700900214";

const attester = Keypair.random();
const owner = Keypair.random();

// A closed local port: if a refusal ever reached the network step, it would fail here
// instead of calling a real server.
const directory = {
  rpcUrl: "http://127.0.0.1:9",
  contractId: CONTRACT,
  attester: attester.publicKey(),
};

function identifierOf(number: string): string {
  return identifierForNumber(number, TEST_KEY.secretKey, TEST_KEY.keyVersion, "bls-test-key");
}

function voucher(over: Partial<Parameters<typeof signRegisterVoucher>[0]> = {}) {
  return signRegisterVoucher({
    attesterSecret: attester.secret(),
    contractId: CONTRACT,
    identifier: identifierOf(NUMBER),
    owner: owner.publicKey(),
    expiresAt: 1_800_000_000,
    issuedAt: 1_799_990_000,
    validUntilLedger: 1000,
    ...over,
  });
}

/** A fake number service: answers every request with the same status and body. */
function service(status: number, body: unknown, headers: Record<string, string> = {}) {
  const calls: { url: string; body: unknown }[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), body: JSON.parse(String(init?.body)) });
    return new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json", ...headers },
    });
  }) as typeof fetch;
  return { calls, fetchImpl };
}

function claim(fetchImpl: typeof fetch) {
  return claimDemoNumber({ attesterUrl: ATTESTER_URL, owner, directory, fetch: fetchImpl });
}

async function refused(number: string, v: RegisterVoucher) {
  const { calls, fetchImpl } = service(201, { number, voucher: v });
  const result = await claim(fetchImpl);
  return { result, calls };
}

describe("claimDemoNumber with records on Stellar", () => {
  it("asks the number service for a voucher with the owner's address only", async () => {
    const { calls, fetchImpl } = service(409, { error: "pool_exhausted" });
    expect(await claim(fetchImpl)).toEqual({ ok: false, error: "pool_exhausted" });
    expect(calls).toEqual([
      { url: `${ATTESTER_URL}/v1/demo/voucher`, body: { owner: owner.publicKey() } },
    ]);
  });

  it("reports a rate limit with the wait the service gave", async () => {
    const { fetchImpl } = service(429, { error: "rate_limited", retryAfter: 42 });
    expect(await claim(fetchImpl)).toEqual({ ok: false, error: "rate_limited", retryAfter: 42 });
  });

  it("reports unavailable when the service is down or answers something else", async () => {
    expect(await claim(service(503, { error: "unavailable" }).fetchImpl)).toEqual({
      ok: false,
      error: "unavailable",
    });
    expect(await claim(service(201, { number: NUMBER }).fetchImpl)).toEqual({
      ok: false,
      error: "unavailable",
    });
    const down = (async () => {
      throw new TypeError("network");
    }) as unknown as typeof fetch;
    expect(await claim(down)).toEqual({ ok: false, error: "unavailable" });
  });

  it("refuses a voucher made out to another owner", async () => {
    const { result } = await refused(
      NUMBER,
      await voucher({ owner: Keypair.random().publicKey() }),
    );
    expect(result).toEqual({ ok: false, error: "bad_voucher" });
  });

  it("refuses a voucher for a different number than the one the service named", async () => {
    const { result } = await refused("+447700900215", await voucher());
    expect(result).toEqual({ ok: false, error: "bad_voucher" });
  });

  it("refuses a number outside the demo range, even with a matching voucher", async () => {
    // A fictional US number (555-01xx), so nobody's: the demo service must not hand it out.
    const outside = "+12025550123";
    const { result } = await refused(outside, await voucher({ identifier: identifierOf(outside) }));
    expect(result).toEqual({ ok: false, error: "bad_voucher" });
  });

  it("refuses a voucher for another contract or from another attester", async () => {
    const otherContract = await refused(NUMBER, await voucher({ contractId: OTHER_CONTRACT }));
    expect(otherContract.result).toEqual({ ok: false, error: "bad_voucher" });

    const otherAttester = await refused(
      NUMBER,
      await voucher({ attesterSecret: Keypair.random().secret() }),
    );
    expect(otherAttester.result).toEqual({ ok: false, error: "bad_voucher" });
    // One request each: the voucher. Nothing was retried and nothing else was asked.
    expect(otherContract.calls).toHaveLength(1);
    expect(otherAttester.calls).toHaveLength(1);
  });

  it("does not use the stand-in store for a wallet that signs elsewhere", async () => {
    const { calls, fetchImpl } = service(201, {});
    const result = await claimDemoNumber({
      attesterUrl: ATTESTER_URL,
      owner: { address: owner.publicKey(), signTransaction: async (tx) => tx },
      fetch: fetchImpl,
    });
    expect(result).toEqual({ ok: false, error: "unavailable" });
    expect(calls).toHaveLength(0);
  });
});

describe("revokeDemoNumber", () => {
  it("refuses anything that is not an identifier, before any request", async () => {
    const { calls, fetchImpl } = service(200, {});
    const result = await revokeDemoNumber({
      attesterUrl: ATTESTER_URL,
      owner,
      identifier: "not-an-identifier",
      directory,
      fetch: fetchImpl,
    });
    expect(result).toEqual({ ok: false, error: "not_found" });
    expect(calls).toHaveLength(0);
  });
});
