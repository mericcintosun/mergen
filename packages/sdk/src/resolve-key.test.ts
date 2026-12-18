import { describe, expect, it } from "vitest";
import {
  bytesToHex,
  evaluate,
  hexToBytes,
  identifierForNumber,
  lookupKeyFromHex,
  newLookupSecret,
} from "@mergenpay/core";
import { Keypair } from "@stellar/stellar-sdk";
import { resolvePhone } from "./resolve";

// A deployment with a key of its own: the blind path must check against that key, and only it.
const NUMBER = "+447700900900";
const PEPPER = "http://pepper.test";
const ATTESTER = "http://attester.test";
const key = lookupKeyFromHex(newLookupSecret(), 1);
const other = lookupKeyFromHex(newLookupSecret(), 1);
const owner = Keypair.random().publicKey();
const identifier = identifierForNumber(NUMBER, key.secretKey, key.keyVersion, "bls");

function services(evaluatesWith: bigint) {
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === `${PEPPER}/v1/evaluate`) {
      const body = JSON.parse(String(init?.body)) as { keyVersion: number; blinded: string };
      if (body.keyVersion !== key.keyVersion)
        return Response.json({ error: "bad_key_version" }, { status: 400 });
      return Response.json({
        evaluated: bytesToHex(evaluate(hexToBytes(body.blinded), evaluatesWith)),
      });
    }
    if (url === `${ATTESTER}/v1/records/${identifier}`) {
      const now = new Date().toISOString();
      return Response.json({
        status: "found",
        record: {
          identifier,
          owner,
          source: "demo",
          claimedAt: now,
          ownerSince: now,
          expiresAt: now,
          mark: 7,
          markSince: now,
          store: "stellar",
          identifierMode: "bls",
        },
      });
    }
    return Response.json({ status: "none" });
  }) as typeof fetch;
  return fetchImpl;
}

describe("a lookup service with a key of its own", () => {
  it("finds the number when its answer matches the public key it was given", async () => {
    const found = await resolvePhone(NUMBER, {
      attesterUrl: ATTESTER,
      pepperUrl: PEPPER,
      lookupKey: key,
      fetch: services(key.secretKey),
    });
    expect(found).toMatchObject({ status: "found", path: "blind", destination: owner });
  });

  it("refuses an answer made with any other key, the published test key included", async () => {
    for (const lookupKey of [undefined, other]) {
      const res = await resolvePhone(NUMBER, {
        attesterUrl: ATTESTER,
        pepperUrl: PEPPER,
        lookupKey,
        fetch: services(key.secretKey),
      });
      expect(res.status).not.toBe("found");
    }
    const wrong = await resolvePhone(NUMBER, {
      attesterUrl: ATTESTER,
      pepperUrl: PEPPER,
      lookupKey: key,
      fetch: services(other.secretKey),
    });
    expect(wrong).toEqual({ status: "unavailable" });
  });
});
