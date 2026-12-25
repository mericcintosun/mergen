import { Keypair, Networks } from "@stellar/stellar-sdk";
import { describe, expect, it, vi } from "vitest";
import { handle, type BridgeEnv } from "./app";

// The wallet address service on the main network. Fictional numbers only (+44 7700 900 xxx).

const ORIGIN = "https://pay.example";
const DOMAIN = "pay.example";
const NUMBER = "+447700900900";
const OWNER = Keypair.random().publicKey();

type Ask = (input: string, init?: RequestInit) => Promise<Response>;

/** The service on the main network, in front of a number service that knows one number. */
function service(network: string | undefined, attester?: Ask): BridgeEnv {
  const knowsOne: Ask = async (_url, init) => {
    const { number } = JSON.parse(String(init?.body)) as { number: string };
    const found = { status: "found", record: { owner: OWNER } };
    return Response.json(number === NUMBER ? found : { status: "none" });
  };
  return {
    MERGEN_NETWORK: network,
    FEDERATION_DOMAIN: DOMAIN,
    PUBLIC_ORIGIN: ORIGIN,
    ATTESTER: { fetch: attester ?? knowsOne },
  };
}

const mainnet = service("mainnet");
const ask = (path: string, env = mainnet) => handle(new Request(`${ORIGIN}${path}`), env);
const question = (number = NUMBER) =>
  `/address?q=${encodeURIComponent(`${number}*${DOMAIN}`)}&type=name`;

describe("the main network", () => {
  it("is named in stellar.toml", async () => {
    const toml = await (await ask("/.well-known/stellar.toml")).text();
    expect(toml).toBe(
      `FEDERATION_SERVER="${ORIGIN}/address"\nNETWORK_PASSPHRASE="${Networks.PUBLIC}"\n`,
    );
  });

  it("gets the address and no memo, in the GET and in the POST form", async () => {
    const answer = { stellar_address: `${NUMBER}*${DOMAIN}`, account_id: OWNER };
    const viaGet = await ask(question());
    expect(viaGet.status).toBe(200);
    expect(await viaGet.json()).toEqual(answer);
    const viaPost = await handle(
      new Request(`${ORIGIN}/address`, {
        method: "POST",
        body: JSON.stringify({ q: `${NUMBER}*${DOMAIN}`, type: "name" }),
      }),
      mainnet,
    );
    expect(await viaPost.json()).toEqual(answer);
  });

  it("gets the same one 404 for every miss as the test network does", async () => {
    const paths = [question("+447700900901"), "/address/", "/address", "/nope"];
    for (const path of paths) {
      const [main, test] = await Promise.all([ask(path), ask(path, service(undefined))]);
      expect(main.status).toBe(404);
      expect(await main.text()).toBe(await test.text());
    }
  });

  it("gives the number service time to ask Stellar a second time, and then gives up", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("AbortSignal", { ...AbortSignal, timeout: timeoutSignal });
    try {
      const silent: Ask = (_url, init) =>
        new Promise((_, reject) => {
          init!.signal!.addEventListener("abort", () => reject(new Error("gave up")));
        });
      const waited = async (network: string | undefined) => {
        const from = Date.now();
        const answer = ask(question(), service(network, silent)).then(async (res) => ({
          status: res.status,
          after: Date.now() - from,
        }));
        await vi.advanceTimersByTimeAsync(10_000);
        return answer;
      };
      expect(await waited("mainnet")).toEqual({ status: 503, after: 6_000 });
      expect(await waited(undefined)).toEqual({ status: 503, after: 6_000 });
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});

describe("the test network", () => {
  it("keeps its memo and its passphrase whenever the setting is not exactly mainnet", async () => {
    for (const network of [undefined, "", "testnet", "Mainnet"]) {
      const env = service(network);
      expect(await (await ask(question(), env)).json()).toMatchObject({
        memo_type: "text",
        memo: "TESTNET",
      });
      expect(await (await ask("/.well-known/stellar.toml", env)).text()).toContain(
        Networks.TESTNET,
      );
    }
  });
});

describe("a number inside a shared account", () => {
  const customer = (muxedId: unknown): Ask => {
    return async () => Response.json({ status: "found", record: { owner: OWNER, muxedId } });
  };

  it("comes with its customer's number as an id memo, on both networks", async () => {
    for (const network of ["mainnet", undefined]) {
      const res = await ask(question(), service(network, customer("18446744073709551615")));
      expect(await res.json()).toEqual({
        stellar_address: `${NUMBER}*${DOMAIN}`,
        account_id: OWNER,
        memo_type: "id",
        memo: "18446744073709551615",
      });
    }
  });

  it("is a miss when that number cannot be read, rather than a payment to nobody", async () => {
    for (const muxedId of [7, "", "-1", "seven", "1".repeat(21), {}]) {
      const res = await ask(question(), service(undefined, customer(muxedId)));
      expect(res.status, JSON.stringify(muxedId)).toBe(404);
    }
  });
});

/** AbortSignal.timeout runs on the runtime's own clock; this one runs on the test's. */
function timeoutSignal(ms: number): AbortSignal {
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}
