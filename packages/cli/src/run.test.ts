import { Keypair } from "@stellar/stellar-sdk";
import type { PayPhoneNumberOptions, PaymentPreview } from "@mergenpay/sdk";
import * as sdk from "@mergenpay/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
// The other half of a lookup, which the command itself has no use for.
import {
  TEST_LOOKUP_KEY,
  bytesToHex,
  evaluate,
  hexToBytes,
  identifierForNumber,
} from "../../core/src/index";
import manifest from "../package.json" with { type: "json" };
import { run, type RunDeps } from "./run";

vi.mock("@mergenpay/sdk", async (original) => {
  const real = await original<typeof sdk>();
  return {
    ...real,
    resolvePhone: vi.fn(real.resolvePhone),
    payPhoneNumber: vi.fn(),
    createGuestKeys: vi.fn(),
  };
});
const resolvePhone = vi.mocked(sdk.resolvePhone);
const payPhoneNumber = vi.mocked(sdk.payPhoneNumber);
const createGuestKeys = vi.mocked(sdk.createGuestKeys);

// Fictional numbers only: +44 7700 900 000-999, the demo's own, and +1 212 555 01xx for a real one.
const NUMBER = "+447700900214";
const REAL = "+12125550123";
const OWNER = "GAS676ZCZ4GRG66PQ55KTC4OVLUJH6ARWUXSJWFSMBFZMNKFLWRJHP3B";
const RECORD = {
  identifier: "e8baaf34180ede36eeb19971fa603826cb4773ca2868a5057560fc05f6c339d7",
  owner: OWNER,
  source: "demo" as const,
  claimedAt: "2026-12-14T10:00:00.000Z",
  ownerSince: "2026-12-16T10:00:00.000Z",
  expiresAt: "2027-03-14T10:00:00.000Z",
  mark: 46 * 128 + 61 * 128 * 128,
  markSince: "2026-12-14T10:00:00.000Z",
  store: "stellar" as const,
  identifierMode: "bls" as const,
};

function service(body: unknown) {
  const urls: string[] = [];
  const fetchImpl = (async (input: string | URL | Request) => {
    urls.push(String(input));
    return Response.json(body);
  }) as typeof fetch;
  return { fetchImpl, urls };
}

async function runWith(argv: string[], over: Partial<RunDeps> = {}) {
  const out: string[] = [];
  const notes: string[] = [];
  const code = await run(argv, {
    out: (line) => out.push(line),
    note: (line) => notes.push(line),
    ask: async () => "no",
    env: {},
    ...over,
  });
  return { code, text: out.join("\n"), notes: notes.join("\n") };
}

describe("mergen find", () => {
  const at = ["--attester", "http://a.test"];

  it("shows the pictures and since when, and never echoes the number", async () => {
    const { fetchImpl, urls } = service({ status: "found", record: RECORD });
    const { code, text } = await runWith(["find", NUMBER, ...at], { fetch: fetchImpl });
    expect(code).toBe(0);
    expect(urls).toEqual(["http://a.test/v1/lookup"]);
    expect(text).toContain("🦊 🌙 🍋  fox, moon, lemon");
    expect(text).toContain("has had this number since 14 December 2026");
    expect(text).toContain("behind this number since 16 December 2026");
    expect(text).toContain(OWNER);
    // This service was sent the number, and the output says so.
    expect(text).toContain("The number was sent to the lookup service.");
    expect(text).not.toContain("7700900214");
  });

  it("prints JSON for scripts, without the number", async () => {
    const { fetchImpl } = service({ status: "found", record: RECORD });
    const { text } = await runWith(["find", NUMBER, ...at, "--json"], { fetch: fetchImpl });
    expect(JSON.parse(text)).toMatchObject({
      status: "found",
      destination: OWNER,
      pictures: ["fox", "moon", "lemon"],
    });
    expect(text).not.toContain("7700900214");
  });

  it("says of a practice number that its login was a pretend one", async () => {
    const practice = service({ status: "found", record: RECORD });
    const { text } = await runWith(["find", "+12125550142", ...at], { fetch: practice.fetchImpl });
    expect(text).toContain("This is a practice number. Its login was a pretend one");
    expect(text).not.toContain("2125550142");
    const json = await runWith(["find", "+12125550142", ...at, "--json"], {
      fetch: practice.fetchImpl,
    });
    expect(JSON.parse(json.text)).toMatchObject({ status: "found", practice: true });

    const madeUp = service({ status: "found", record: RECORD });
    const other = await runWith(["find", NUMBER, ...at], { fetch: madeUp.fetchImpl });
    expect(other.text).not.toContain("practice");
  });

  it("finds a real number at a local service, which stores it under an identifier of its own", async () => {
    const { secretKey, keyVersion } = TEST_LOOKUP_KEY;
    const identifier = identifierForNumber(REAL, secretKey, keyVersion, "bls", 2);
    const bodies: string[] = [];
    const services = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      bodies.push(`${url} ${String(init?.body ?? "")}`);
      if (url === "http://localhost:8793/v1/evaluate") {
        const { blinded } = JSON.parse(String(init!.body)) as { blinded: string };
        return Response.json({ evaluated: bytesToHex(evaluate(hexToBytes(blinded), secretKey)) });
      }
      return Response.json(
        url === `http://localhost:8792/v1/records/${identifier}`
          ? { status: "found", record: { ...RECORD, identifier, identifierMode: "bls-test-key" } }
          : { status: "none" },
      );
    }) as typeof fetch;
    const { code, text } = await runWith(["find", REAL, "--local"], { fetch: services });
    expect(code).toBe(0);
    expect(text).toContain("Nobody was told which number you looked up");
    expect(`${text}${bodies.join()}`).not.toContain("2125550123");
  });

  it("says in JSON whose word a link rests on, so that a script can hand it on", async () => {
    const { contractId: attester } = sdk.TESTNET_DEPLOYMENT.telegram!;
    resolvePhone.mockResolvedValueOnce({
      status: "found",
      path: "blind",
      e164: REAL,
      destination: OWNER,
      record: { ...RECORD, attester },
    });
    const { text } = await runWith(["find", REAL, "--json"]);
    expect(resolvePhone).toHaveBeenLastCalledWith(REAL, {});
    expect(JSON.parse(text)).toMatchObject({ status: "found", record: { attester } });
    expect(text).not.toContain("2125550123");
  });

  it("says when there is nobody, and refuses an impossible number without a request", async () => {
    const { fetchImpl, urls } = service({ status: "none" });
    const none = await runWith(["find", NUMBER, ...at], { fetch: fetchImpl });
    expect(none).toMatchObject({ code: 1, text: "Nobody has linked this number." });
    const short = await runWith(["find", "+4477009", ...at], { fetch: fetchImpl });
    expect(short.code).toBe(2);
    expect(urls).toHaveLength(1);
  });
});

describe("mergen pay", () => {
  const key = Keypair.random();
  const env = { MERGEN_SECRET: key.secret() };
  const preview: PaymentPreview = {
    number: NUMBER,
    record: RECORD,
    person: "first_time",
    newWallet: true,
    amount: "5",
    asset: "USDC",
  };
  const paid = {
    status: "paid" as const,
    hash: "ab",
    explorerUrl: "https://explorer.example/tx/ab",
    record: RECORD,
    amount: "5",
  };
  /** Stands in for the SDK: asks the question it was given, and pays on a yes. */
  const sdkThatAsks = async (opts: PayPhoneNumberOptions) =>
    (await opts.confirm!(preview))
      ? paid
      : { status: "not_paid" as const, reason: "declined" as const, message: "Said no." };

  beforeEach(() => {
    payPhoneNumber.mockReset().mockImplementation(sdkThatAsks);
    createGuestKeys.mockReset();
  });

  it("shows who it is and pays only after a yes", async () => {
    const no = await runWith(["pay", NUMBER, "5"], { env });
    expect(no).toMatchObject({ code: 1, text: "Nothing was sent. Said no." });
    expect(no.notes).toContain("5 USDC to 🦊 🌙 🍋  fox, moon, lemon");
    expect(no.notes).toContain("less than 7 days ago");

    const yes = await runWith(["pay", NUMBER, "5"], { env, ask: async () => " Yes " });
    expect(yes.code).toBe(0);
    expect(yes.text).toContain("https://explorer.example/tx/ab");
    expect(payPhoneNumber.mock.lastCall![0]).toMatchObject({ from: key.publicKey(), amount: "5" });
    expect(`${yes.text}${yes.notes}`).not.toContain(key.secret());
  });

  it("does not ask with --yes, and passes on the rest", async () => {
    const line = ["pay", NUMBER, "5", "--yes", "--dollars", "--asset", "xlm", "--note", "Hi"];
    expect((await runWith(line, { env })).code).toBe(0);
    expect(payPhoneNumber.mock.lastCall![0]).toMatchObject({
      dollars: "5",
      asset: "XLM",
      note: "Hi",
    });
    expect(payPhoneNumber.mock.lastCall![0].amount).toBeUndefined();
  });

  it("pays a real number in the same way: the payment goes by whoever vouches for it", async () => {
    const { contractId: attester } = sdk.TESTNET_DEPLOYMENT.telegram!;
    payPhoneNumber.mockResolvedValue({ ...paid, record: { ...RECORD, attester } });
    const { code, text } = await runWith(["pay", REAL, "5", "--yes", "--json"], { env });
    expect(code).toBe(0);
    // Nothing is set here that could stand in the way of the SDK's rule: no attester, no places.
    expect(Object.keys(payPhoneNumber.mock.lastCall![0]).sort()).toEqual(
      ["amount", "asset", "confirm", "from", "note", "number", "signTransaction"].sort(),
    );
    expect(payPhoneNumber.mock.lastCall![0].number).toBe(REAL);
    expect(JSON.parse(text)).toMatchObject({ status: "paid", record: { attester } });
  });

  it("pays by no service that the line names: its answer could lead to any wallet", async () => {
    // `find` shows what such a service says. A payment would take its word for the wallet.
    const { fetchImpl, urls } = service({ status: "found", record: RECORD });
    for (const places of [
      ["--local"],
      ["--attester", "http://a.test"],
      ["--attester", "http://a.test", "--pepper", "http://p.test"],
    ]) {
      for (const number of [NUMBER, REAL]) {
        const line = ["pay", number, "1", "--yes", ...places];
        const { code, text } = await runWith(line, { env, fetch: fetchImpl });
        expect(code, line.slice(4).join(" ")).toBe(2);
        expect(text).toBe("pay works with the public demo only. Leave out --local and --attester.");
      }
    }
    expect(urls).toEqual([]);
    expect(payPhoneNumber).not.toHaveBeenCalled();
  });

  it("can pay from a new test wallet, and says so when there is no payer", async () => {
    createGuestKeys.mockResolvedValue({ payer: key } as never);
    expect((await runWith(["pay", NUMBER, "1", "--test-wallet", "-y"])).code).toBe(0);
    expect(payPhoneNumber.mock.lastCall![0].from).toBe(key.publicKey());

    payPhoneNumber.mockClear();
    const nobody = await runWith(["pay", NUMBER, "1", "-y"]);
    expect(nobody.code).toBe(2);
    expect(nobody.text).toContain("MERGEN_SECRET");
    createGuestKeys.mockRejectedValue(new Error("down"));
    expect((await runWith(["pay", NUMBER, "1", "--test-wallet", "-y"])).code).toBe(2);
    expect(payPhoneNumber).not.toHaveBeenCalled();
  });

  it("has the exit codes of find when the line cannot work or nobody could be asked", async () => {
    for (const [reason, code] of [
      ["invalid_number", 2],
      ["invalid_amount", 2],
      ["note_too_long", 2],
      ["unknown_asset", 2],
      ["unavailable", 3],
      ["rate_limited", 3],
      ["not_found", 1],
      ["declined", 1],
      ["failed", 1],
    ] as const) {
      payPhoneNumber.mockResolvedValue({ status: "not_paid", reason, message: "Why." });
      const { code: got, text } = await runWith(["pay", NUMBER, "1", "-y"], { env });
      expect(got, reason).toBe(code);
      expect(text).toBe(reason === "failed" ? "Not paid. Why." : "Nothing was sent. Why.");
    }
  });

  it("keeps standard output JSON with --json, also when it stops before the lookup", async () => {
    const nobody = await runWith(["pay", NUMBER, "1", "-y", "--json"]);
    expect(nobody.code).toBe(2);
    expect(JSON.parse(nobody.text)).toMatchObject({ status: "not_paid", reason: "no_payer" });

    const local = await runWith(["pay", NUMBER, "1", "-y", "--json", "--local"], { env });
    expect(local.code).toBe(2);
    expect(JSON.parse(local.text)).toMatchObject({ status: "not_paid", reason: "find_only" });

    createGuestKeys.mockRejectedValue(new Error("down"));
    const dry = await runWith(["pay", NUMBER, "1", "-y", "--json", "--test-wallet"]);
    expect(JSON.parse(dry.text)).toMatchObject({ status: "not_paid", reason: "no_test_money" });
    expect(payPhoneNumber).not.toHaveBeenCalled();
  });

  it("has its own exit code for an outcome nobody knows", async () => {
    payPhoneNumber.mockResolvedValue({ ...paid, status: "unknown", message: "…" });
    const { code, text } = await runWith(["pay", NUMBER, "1", "-y"], { env });
    expect(code).toBe(3);
    expect(text).toContain("not known how it ended");
  });
});

describe("the command line", () => {
  it("explains itself when it makes no sense", async () => {
    for (const argv of [
      [],
      ["find"],
      ["find", NUMBER, "5"],
      ["pay", NUMBER],
      ["send", NUMBER, "5"],
      ["find", NUMBER, "--nonsense"],
      ["find", NUMBER, "--pepper", "http://p.test"],
    ]) {
      const { code, text } = await runWith(argv);
      expect(code, argv.join(" ")).toBe(2);
      expect(text).toContain("npx @mergenpay/cli find <number>");
    }
    expect((await runWith(["--help"])).code).toBe(0);
  });

  it("names the command as people type it, and never the bare name", async () => {
    const { text } = await runWith(["--help"]);
    expect(text).toContain("npx @mergenpay/cli pay <number> <amount>");
    expect(text).toContain("until 18 March 2027:  npx @mergenpay/cli find +447700900100");
    // `mergen` without the scope is somebody else's package on npm.
    expect(text).not.toMatch(/(^|\s)mergen (find|pay)\b/);
  });

  it("lists the options that only find takes under find", async () => {
    const { text } = await runWith(["--help"]);
    const under = (title: string) => text.split(`Options for ${title}\n`)[1]!.split("\n\n")[0]!;
    expect(under("find")).toContain("--local");
    expect(under("find")).toContain("--attester <url>");
    expect(under("both")).toContain("--json");
    expect(under("both")).toContain("-h, --help");
    expect(under("both")).not.toMatch(/--local|--attester/);
    expect(under("pay")).not.toMatch(/--local|--attester/);
  });

  it("says its version in one line", async () => {
    for (const flag of ["--version", "-v"]) {
      expect(await runWith([flag])).toMatchObject({ code: 0, text: manifest.version });
    }
    expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
