import { describe, expect, it } from "vitest";
import { run } from "./run";

// Fictional numbers only (+44 7700 900 000-999).
const OWNER = "GAS676ZCZ4GRG66PQ55KTC4OVLUJH6ARWUXSJWFSMBFZMNKFLWRJHP3B";
const ID = "e8baaf34180ede36eeb19971fa603826cb4773ca2868a5057560fc05f6c339d7";

function fakeFetch(body: unknown, status = 200) {
  const urls: string[] = [];
  const f = (async (input: string | URL | Request) => {
    urls.push(String(input));
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;
  return { f, urls };
}

async function runWith(argv: string[], fetchImpl?: typeof fetch) {
  const lines: string[] = [];
  const code = await run(argv, {
    out: (l) => lines.push(l),
    ...(fetchImpl ? { fetch: fetchImpl } : {}),
  });
  return { code, text: lines.join("\n") };
}

describe("mergen resolve", () => {
  it("prints the wallet for a found record without echoing the number", async () => {
    const now = new Date().toISOString();
    const { f, urls } = fakeFetch({
      status: "found",
      record: {
        identifier: ID,
        owner: OWNER,
        source: "demo",
        claimedAt: now,
        ownerSince: now,
        expiresAt: now,
        store: "stand-in",
        identifierMode: "bls-test-key",
      },
    });
    const { code, text } = await runWith(
      ["resolve", "+447700900214", "--attester", "http://a.test"],
      f,
    );
    expect(code).toBe(0);
    expect(urls).toEqual(["http://a.test/v1/lookup"]);
    expect(text).toContain(`Found: ${OWNER}`);
    expect(text).toContain("Record store: local stand-in (not on Stellar)");
    expect(text).not.toContain("7700900214");

    const onStellar = fakeFetch({
      status: "found",
      record: {
        identifier: ID,
        owner: OWNER,
        source: "demo",
        claimedAt: now,
        ownerSince: now,
        expiresAt: now,
        store: "stellar",
        identifierMode: "bls-test-key",
      },
    });
    const stellar = await runWith(
      ["resolve", "+447700900214", "--attester", "http://a.test"],
      onStellar.f,
    );
    expect(stellar.text).toContain("Record store: the directory contract on Stellar testnet");

    const json = await runWith(
      ["resolve", "+447700900214", "--attester", "http://a.test", "--json"],
      f,
    );
    expect(JSON.parse(json.text)).toMatchObject({ status: "found", destination: OWNER });
    expect(json.text).not.toContain("7700900214");
  });

  it("exits 1 when no one has claimed the number", async () => {
    const { f } = fakeFetch({ status: "none" });
    const { code, text } = await runWith(["resolve", "+447700900999"], f);
    expect(code).toBe(1);
    expect(text).toBe("No one has claimed this number.");
  });

  it("prints usage for a wrong command", async () => {
    expect((await runWith(["find", "+447700900214"])).code).toBe(2);
    expect((await runWith(["resolve"])).code).toBe(2);
    expect((await runWith(["--help"])).code).toBe(0);
  });

  it("refuses an impossible number without a request", async () => {
    const { f, urls } = fakeFetch({});
    const { code } = await runWith(["resolve", "+4477009"], f);
    expect(code).toBe(2);
    expect(urls).toHaveLength(0);
  });
});
