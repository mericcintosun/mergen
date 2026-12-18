import { identifierForNumber } from "@mergenpay/core";
import { Keypair } from "@stellar/stellar-sdk";
import { afterEach, expect, it, vi } from "vitest";
import { CLIENT_ID, fakeTelegram } from "../../attester/src/telegram/fake-telegram";
import { createGateway, type HostedVars } from "./gateway";
import { DEMO, DEMO_KEY, DEMO_LOOKUP_SECRET, deploymentFiles } from "./test-deployments";

// A real number on the public site, from the first question to the voucher. What differs from
// the number service's own tests is the host around it: Telegram's true name and key address,
// and settings that come from the environment. The number is made up, like every other here.

const ISSUER = "https://oauth.telegram.org";
const KEYS_URL = `${ISSUER}/.well-known/jwks.json`;
const RPC_URL = "https://rpc.test";
const NUMBER = "+447700900555";
const signer = Keypair.random();
const owner = Keypair.random().publicKey();

const vars: HostedVars = {
  MERGEN_DEPLOYMENT: "demo",
  ATTESTER_SECRET: signer.secret(),
  LOOKUP_SECRET: DEMO_LOOKUP_SECRET,
  LOOKUP_KEY_VERSION: "1",
  TELEGRAM_CLIENT_ID: CLIENT_ID,
  RPC_URL,
  // Only tests of the service itself may replace Telegram. A host cannot.
  TELEGRAM_ISSUER: "https://elsewhere.test",
  TELEGRAM_KEYS_URL: "https://elsewhere.test/keys",
};
const gateway = createGateway(vars, deploymentFiles);

const post = (path: string, body: unknown) =>
  gateway(
    new Request(`https://mergen.test/svc/attester/v1/numbers/telegram${path}`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  );

afterEach(() => {
  vi.unstubAllGlobals();
});

it("links a proven number to the wallet that asked, with Telegram's own keys", async () => {
  const telegram = await fakeTelegram();
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    asked.push(url);
    if (url === KEYS_URL) return Response.json(telegram.jwks);
    expect(url).toBe(RPC_URL);
    const { method } = JSON.parse(String(init?.body)) as { method: string };
    const free = { error: "HostError: Error(Contract, #100)" };
    const result = method === "getLatestLedger" ? { sequence: 5000 } : free;
    return Response.json({ jsonrpc: "2.0", id: 1, result });
  });

  const begun = (await (await post("/start", { owner })).json()) as Record<string, string>;
  expect(begun.clientId).toBe(CLIENT_ID);
  const { nonce } = begun;
  const answer = { iss: ISSUER, nonce, phone_number: NUMBER.slice(1) };
  const res = await post("", { owner, nonce, idToken: await telegram.token(answer) });
  expect(res.status).toBe(201);
  expect(await res.json()).toMatchObject({
    number: NUMBER,
    voucher: {
      contractId: DEMO.directory,
      attester: signer.publicKey(),
      owner,
      identifier: identifierForNumber(NUMBER, DEMO_KEY.secretKey, 1, "bls"),
    },
  });
  expect(asked).toEqual([KEYS_URL, RPC_URL, RPC_URL]);

  // An answer in the other issuer's name is refused, whatever the host's settings say.
  const foreign = { ...answer, iss: vars.TELEGRAM_ISSUER };
  const refused = await post("", { owner, nonce, idToken: await telegram.token(foreign) });
  expect(refused.status).toBe(401);
  expect(await refused.json()).toEqual({ error: "token_issuer" });
});
