import { Keypair, StrKey, xdr } from "@stellar/stellar-sdk";
import {
  bytesToHex,
  evaluate,
  hexToBytes,
  identifierForNumber,
  lookupKeyFromHex,
  newLookupSecret,
} from "@mergenpay/core";
import { describe, expect, it } from "vitest";
import { linkNumber, vouchForNumber } from "./vouch";

// The lookup service and the network are stand-ins. The real thing runs in
// examples/own-numbers. Fictional numbers only.
const PEPPER = "https://blind.example";
const RPC = "https://rpc.example";
const NUMBER = "+447700900321";
const key = lookupKeyFromHex(newLookupSecret(), 3);
const attester = Keypair.random();
const owner = Keypair.random();
const places = {
  attesterUrl: "https://numbers.example",
  pepperUrl: PEPPER,
  lookupKey: key,
  directory: {
    rpcUrl: RPC,
    contractId: StrKey.encodeContract(new Uint8Array(32).fill(7)),
    attester: attester.publicKey(),
  },
};

function network(lookups = true) {
  const asked: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    asked.push(`${String(input)} ${String(init?.body)}`);
    if (String(input) === RPC) return Response.json({ result: { sequence: 1000 } });
    if (!lookups) return new Response(null, { status: 503 });
    const { blinded } = JSON.parse(String(init?.body)) as { blinded: string };
    return Response.json({
      evaluated: bytesToHex(evaluate(hexToBytes(blinded), key.secretKey)),
    });
  }) as typeof fetch;
  return { asked, fetch: fetchImpl };
}
const vouch = (
  fetchImpl: typeof fetch,
  number = "+44 7700 900321",
  wallet: string = owner.publicKey(),
) =>
  vouchForNumber({
    ...places,
    attester,
    number,
    owner: wallet,
    days: 30,
    fetch: fetchImpl,
  });

describe("vouching for a number", () => {
  it("signs for exactly this number and this wallet, and tells nobody the number", async () => {
    const { asked, fetch } = network();
    const voucher = await vouch(fetch);
    expect(voucher).toMatchObject({
      attester: attester.publicKey(),
      owner: owner.publicKey(),
      contractId: places.directory.contractId,
      identifier: identifierForNumber(NUMBER, key.secretKey, key.keyVersion, "bls"),
    });
    expect(voucher.expiresAt - voucher.issuedAt).toBe(30 * 86_400);
    expect(asked).toHaveLength(2);
    expect(asked.join()).not.toContain("7700");
  });

  it("signs for a wallet that is a contract as well", async () => {
    const smart = StrKey.encodeContract(new Uint8Array(32).fill(1));
    const voucher = await vouch(network().fetch, NUMBER, smart);
    expect(voucher.owner).toBe(smart);
    const signed = xdr.SorobanAuthorizationEntry.fromXdr(voucher.authEntry, "base64");
    expect(JSON.stringify(signed.toJson())).toContain(smart);
  });

  it("gives nothing when the identifier cannot be found out, or the number is none", async () => {
    await expect(vouch(network(false).fetch)).rejects.toMatchObject({ reason: "unavailable" });
    await expect(vouch(network().fetch, "12345")).rejects.toThrow("phone number");
  });
});

describe("linking with a voucher", () => {
  it("refuses one for another number or another wallet before anything is sent", async () => {
    const { asked, fetch } = network();
    const voucher = await vouch(fetch);
    asked.length = 0;
    const other = await linkNumber({
      ...places,
      number: "+447700900322",
      voucher,
      owner,
      fetch,
    });
    const stranger = Keypair.random();
    const notTheirs = await linkNumber({
      ...places,
      number: NUMBER,
      voucher,
      owner: stranger,
      fetch,
    });
    expect([other, notTheirs]).toEqual([
      { ok: false, error: "bad_voucher" },
      { ok: false, error: "bad_voucher" },
    ]);
    expect(asked.some((request) => request.startsWith(RPC))).toBe(false);
  });
});
