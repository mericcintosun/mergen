import { env } from "cloudflare:test";
import { MAINNET } from "@mergenpay/sdk";
import { xdr } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import app from "./app";
import { fakeRpcs, returns, type Invocation } from "./fake-rpc";
import { RateBoard } from "./rates";

// The rates are read from Reflector's two feeds, which are faked here.

const TESTNET_RPC = "https://rpc.test";
const [MAIN_ONE, MAIN_TWO] = MAINNET.rpcUrls as [string, string];
const NOW = 1_800_000_000_000;
const FIVE_MINUTES = 300_000;

/** Dollars for one unit, as Reflector stores them: whole numbers with 14 places. */
const priced = (dollars: number, at: number) =>
  returns(
    xdr.ScVal.scvMap([
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol("price"),
        val: i128(BigInt(Math.round(dollars * 1e14))),
      }),
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol("timestamp"),
        val: xdr.ScVal.scvU64(BigInt(at)),
      }),
    ]),
  );
const i128 = (value: bigint) =>
  xdr.ScVal.scvI128(new xdr.Int128Parts({ hi: value >> 64n, lo: value & (2n ** 64n - 1n) }));

type Prices = Record<string, [dollars: number, at: number]>;

/** A feed that knows these prices. Anything else it answers with nothing, as Reflector does. */
function feed(prices: Prices) {
  return ({ method, args }: Invocation) => {
    if (method === "decimals") return returns(xdr.ScVal.scvU32(14));
    const [kind, symbol] = args[0] as [string, string];
    expect([method, kind]).toEqual(["lastprice", "Other"]);
    const price = prices[symbol];
    return price ? priced(...price) : returns(xdr.ScVal.scvVoid());
  };
}

const seconds = NOW / 1000;
const XLM = feed({ XLM: [0.1133, seconds - 60] });
const CURRENCIES: Prices = { TRY: [0.0195, seconds - 200], EUR: [1.07, seconds - 100] };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** AbortSignal.timeout runs on the runtime's own clock; this one runs on the test's. */
function timeoutSignal(ms: number): AbortSignal {
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

describe("the rates", () => {
  it("come from both feeds, each with the time it was priced and read", async () => {
    const rpc = fakeRpcs({
      [TESTNET_RPC]: { simulate: XLM },
      [MAIN_ONE]: { simulate: feed(CURRENCIES) },
    });
    const board = new RateBoard([TESTNET_RPC]);
    const rates = await board.now(NOW);
    expect(rates!.dollarsPer.XLM).toBeCloseTo(0.1133, 10);
    expect(rates!.dollarsPer.TRY).toBeCloseTo(0.0195, 10);
    // Only what a feed has a price for. Nothing is filled in.
    expect(Object.keys(rates!.dollarsPer).sort()).toEqual(["EUR", "TRY", "XLM"]);
    const at = (s: number) => new Date(s * 1000).toISOString();
    expect(rates).toMatchObject({
      at: at(seconds - 200),
      groups: {
        xlm: { pricedAt: at(seconds - 60), readAt: at(seconds) },
        currencies: { pricedAt: at(seconds - 200), readAt: at(seconds) },
      },
    });

    // For five minutes nobody is asked again, however many ask here.
    const asked = rpc.calls.length;
    await Promise.all(Array.from({ length: 5 }, () => board.now(NOW + FIVE_MINUTES - 1)));
    expect(rpc.calls).toHaveLength(asked);
    // Then everybody waits for one new reading, without the unit, which never changes.
    await Promise.all(Array.from({ length: 5 }, () => board.now(NOW + FIVE_MINUTES)));
    expect(rpc.calls).toHaveLength(asked + asked - 2);
  });

  it("leave out what is missing, too old or not a price", async () => {
    fakeRpcs({
      [TESTNET_RPC]: { simulate: feed({ XLM: [0.1133, seconds - 901] }) },
      [MAIN_ONE]: {
        simulate: feed({
          ...CURRENCIES,
          BRL: [0.17, seconds - 3601],
          MXN: [0, seconds],
          ARS: [-1, seconds],
        }),
      },
    });
    const rates = await new RateBoard([TESTNET_RPC]).now(NOW);
    expect(Object.keys(rates!.dollarsPer).sort()).toEqual(["EUR", "TRY"]);
    expect(rates!.groups.xlm).toBeNull();
  });

  it("ask the main network's second server when the first one turns them away", async () => {
    const rpc = fakeRpcs({
      [TESTNET_RPC]: { simulate: XLM },
      [MAIN_ONE]: { fails: "down" },
      [MAIN_TWO]: { simulate: feed(CURRENCIES) },
    });
    const rates = await new RateBoard([TESTNET_RPC]).now(NOW);
    expect(rates!.dollarsPer.EUR).toBeCloseTo(1.07, 10);
    expect(rpc.calls.some((call) => call.url === MAIN_TWO)).toBe(true);
  });

  it("stay as they were while a feed is away, until they are too old to show", async () => {
    fakeRpcs({
      [TESTNET_RPC]: { simulate: XLM },
      [MAIN_ONE]: { simulate: feed(CURRENCIES) },
    });
    const board = new RateBoard([TESTNET_RPC]);
    await board.now(NOW);
    const away = fakeRpcs({
      [TESTNET_RPC]: { fails: "down" },
      [MAIN_ONE]: { fails: "down" },
      [MAIN_TWO]: { fails: "down" },
    });
    const later = await board.now(NOW + 10 * 60_000);
    expect(Object.keys(later!.dollarsPer).sort()).toEqual(["EUR", "TRY", "XLM"]);
    // A feed that did not answer is not asked again at once.
    const asked = away.calls.length;
    await board.now(NOW + 10 * 60_000 + 1_000);
    expect(away.calls).toHaveLength(asked);

    const muchLater = await board.now(NOW + 20 * 60_000);
    expect(Object.keys(muchLater!.dollarsPer).sort()).toEqual(["EUR", "TRY"]);
    expect(await board.now(NOW + 2 * 3600_000)).toBeNull();
  });
});

describe("a feed whose servers stay silent", () => {
  it("is given up on long before the host stops waiting, and the last prices stay", async () => {
    fakeRpcs({ [TESTNET_RPC]: { simulate: XLM }, [MAIN_ONE]: { simulate: feed(CURRENCIES) } });
    const board = new RateBoard([TESTNET_RPC]);
    await board.now(NOW);

    vi.useFakeTimers();
    vi.stubGlobal("AbortSignal", { ...AbortSignal, timeout: timeoutSignal });
    fakeRpcs({
      [TESTNET_RPC]: { simulate: XLM },
      [MAIN_ONE]: { fails: "silent" },
      [MAIN_TWO]: { fails: "silent" },
    });
    let later: Awaited<ReturnType<RateBoard["now"]>> | undefined;
    void board.now(NOW + 10 * 60_000).then((rates) => (later = rates));
    // Fifteen currencies, each with two servers to wait for: asked one after the other to the
    // end, that takes longer than the 30 seconds a function has.
    await vi.advanceTimersByTimeAsync(20_000);
    expect(later).toBeDefined();
    expect(Object.keys(later!.dollarsPer).sort()).toEqual(["EUR", "TRY", "XLM"]);
  });
});

describe("GET /v1/rates", () => {
  const get = (settings = {}) =>
    app.fetch(new Request("http://attester.test/v1/rates"), { ...env, ...settings });

  it("may be cached for five minutes, unlike every other answer", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    fakeRpcs({
      "https://rates.test": { simulate: XLM },
      [MAIN_ONE]: { simulate: feed(CURRENCIES) },
    });
    const res = await get({ RPC_URL: "https://rates.test" });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(
      "public, max-age=60, s-maxage=300, stale-while-revalidate=3600",
    );
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
  });

  it("is a 503 that nobody keeps when neither feed has an answer", async () => {
    fakeRpcs({
      "https://none.test": { fails: "down" },
      [MAIN_ONE]: { fails: "down" },
      [MAIN_TWO]: { fails: "down" },
    });
    const res = await get({ RPC_URL: "https://none.test" });
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("is not there on the main network's host", async () => {
    expect((await get({ MERGEN_NETWORK: "mainnet" })).status).toBe(404);
  });
});
