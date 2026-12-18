import { Keypair, StrKey } from "@stellar/stellar-sdk";
import {
  bytesToHex,
  evaluate,
  hexToBytes,
  identifierForNumber,
  lookupKeyFromHex,
  newLookupSecret,
} from "@mergenpay/core";
import { describe, expect, it } from "vitest";
import { signRegisterVoucher } from "./directory";
import { claimProvenNumber, numberInToken, startNumberProof } from "./proof";

// What is refused before anything is sent to the network. Numbers of the fiction ranges only:
// +1 202 555 01xx stands in for a number that a person would prove.
const NUMBER = "+12025550123";
const SERVICE = "https://numbers.example";
const PEPPER = "https://blind.example";
const CONTRACT = StrKey.encodeContract(new Uint8Array(32).fill(7));
const key = lookupKeyFromHex(newLookupSecret(), 1);
const attester = Keypair.random();
const owner = Keypair.random();

const base64url = (value: unknown) =>
  btoa(JSON.stringify(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const tokenFor = (digits: unknown) => `${base64url({})}.${base64url({ phone_number: digits })}.sig`;

function voucher(number: string) {
  return signRegisterVoucher({
    attesterSecret: attester.secret(),
    contractId: CONTRACT,
    identifier: identifierForNumber(number, key.secretKey, key.keyVersion, "bls"),
    owner: owner.publicKey(),
    expiresAt: 1_800_000_000,
    issuedAt: 1_799_990_000,
    validUntilLedger: 1000,
  });
}

function claim(status: number, body: unknown, idToken = tokenFor("12025550123")) {
  const calls: { url: string; body: unknown }[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const sent = JSON.parse(String(init?.body)) as { blinded?: string };
    calls.push({ url: String(input), body: sent });
    if (String(input).startsWith(PEPPER)) {
      const evaluated = evaluate(hexToBytes(sent.blinded!), key.secretKey);
      return Response.json({ evaluated: bytesToHex(evaluated) });
    }
    return Response.json(body, { status });
  }) as typeof fetch;
  const shown: string[] = [];
  const result = claimProvenNumber({
    attesterUrl: SERVICE,
    pepperUrl: PEPPER,
    lookupKey: key,
    // A closed port: a claim that gets this far fails here, and not on a real network.
    directory: {
      rpcUrl: "http://127.0.0.1:9",
      contractId: CONTRACT,
      attester: attester.publicKey(),
    },
    owner,
    nonce: "n",
    idToken,
    onNumber: (number) => shown.push(number),
    fetch: fetchImpl,
  });
  return result.then((r) => ({ result: r, calls, shown }));
}

describe("starting a proof", () => {
  const start = (status: number, body: unknown) =>
    startNumberProof({
      attesterUrl: SERVICE,
      owner: owner.publicKey(),
      fetch: (async () => Response.json(body, { status })) as unknown as typeof fetch,
    });

  it("hands over what the login window needs", async () => {
    const body = { clientId: 123456, nonce: "n", expiresAt: "2026-12-17T01:00:00Z" };
    expect(await start(200, body)).toEqual({ ...body, clientId: "123456" });
  });

  it("is null where real numbers are not taken", async () => {
    expect(await start(404, { error: "not_found" })).toBeNull();
    expect(await start(200, { clientId: 1 })).toBeNull();
  });
});

describe("linking a proven number", () => {
  it("shows the number once the voucher is checked, by a lookup of its own", async () => {
    const { shown, calls } = await claim(201, { number: NUMBER, voucher: await voucher(NUMBER) });
    expect(shown).toEqual([NUMBER]);
    expect(calls.map((c) => c.url)).toEqual([
      `${SERVICE}/v1/numbers/telegram`,
      `${PEPPER}/v1/evaluate`,
    ]);
    // The blind service is asked about a point, never about the number.
    expect(JSON.stringify(calls[1])).not.toContain("2025550123");
  });

  it("refuses a voucher for another number than the one in the token", async () => {
    const other = "+12025550199";
    const named = await claim(201, { number: other, voucher: await voucher(other) });
    expect(named.result).toEqual({ ok: false, error: "bad_voucher" });
    const hidden = await claim(201, { number: NUMBER, voucher: await voucher(other) });
    expect(hidden.result).toEqual({ ok: false, error: "bad_voucher" });
    expect([...named.shown, ...hidden.shown]).toEqual([]);
  });

  it("passes on what the service says", async () => {
    for (const [status, body, error] of [
      [401, { error: "not_proven" }, "not_proven"],
      [400, { error: "invalid_request" }, "not_proven"],
      [409, { error: "taken" }, "taken"],
      [404, { error: "not_found" }, "unavailable"],
      [503, { error: "unavailable" }, "unavailable"],
    ] as const) {
      expect((await claim(status, body)).result).toEqual({ ok: false, error });
    }
  });

  it("reads the number out of a token, with or without a plus, and nothing else", () => {
    expect(numberInToken(tokenFor("12025550123"))).toBe(NUMBER);
    expect(numberInToken(tokenFor("+12025550123"))).toBe(NUMBER);
    for (const bad of [tokenFor("abc"), tokenFor(5), "x.y.z", "", tokenFor("0202")]) {
      expect(numberInToken(bad)).toBeNull();
    }
  });
});
