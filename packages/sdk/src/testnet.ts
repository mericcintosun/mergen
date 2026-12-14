import {
  Horizon,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  BASE_FEE,
} from "@stellar/stellar-sdk";
import { getFetch, isObject, joinUrl, requestJson } from "./http";
import { PaymentError, submitPayment } from "./payments";

/** Stellar testnet endpoints. Testnet only: nothing in this package touches mainnet. */
export const TESTNET = Object.freeze({
  networkPassphrase: Networks.TESTNET,
  horizonUrl: "https://horizon-testnet.stellar.org",
  rpcUrl: "https://soroban-testnet.stellar.org",
  friendbotUrl: "https://friendbot.stellar.org",
  explorerUrl: "https://stellar.expert/explorer/testnet",
});

export type GuestKeysStep = "keys" | "funding";

/** Funding failed. stage says where: Friendbot (and the proxy), or the createAccount transaction. */
export class FundingError extends Error {
  override readonly name = "FundingError";
  readonly stage: "friendbot" | "create_account";
  readonly codes: string[];
  constructor(stage: "friendbot" | "create_account", codes: string[] = []) {
    super(
      stage === "friendbot"
        ? "Testnet funding did not arrive"
        : "Could not create the owner account",
    );
    this.stage = stage;
    this.codes = codes;
  }
}

/** Friendbot answers when its payment is in a ledger. That took 5.3 s in one run, and more under load. */
const FAUCET_TIMEOUT_MS = 45_000;

async function friendbot(
  friendbotUrl: string,
  address: string,
  fetchImpl: typeof fetch,
): Promise<boolean> {
  const url = `${friendbotUrl.replace(/\/+$/, "")}/?addr=${encodeURIComponent(address)}`;
  const res = await requestJson(fetchImpl, url, { method: "GET", timeoutMs: FAUCET_TIMEOUT_MS });
  return res !== null && res.status >= 200 && res.status < 300;
}

/** Whether the account exists on testnet. A funding whose answer was lost still counts. */
async function accountExists(
  horizonUrl: string,
  address: string,
  fetchImpl: typeof fetch,
): Promise<boolean> {
  const res = await requestJson(fetchImpl, joinUrl(horizonUrl, `/accounts/${address}`), {
    method: "GET",
  });
  return res !== null && res.status === 200 && isObject(res.body) && res.body.id === address;
}

async function fundProxy(
  fundProxyUrl: string,
  address: string,
  fetchImpl: typeof fetch,
): Promise<boolean> {
  // Accepts either the demo service base URL or the full /v1/dev/fund endpoint.
  const url = /\/v1\/dev\/fund\/?$/.test(fundProxyUrl)
    ? fundProxyUrl
    : joinUrl(fundProxyUrl, "/v1/dev/fund");
  const res = await requestJson(fetchImpl, url, {
    method: "POST",
    body: { address },
    timeoutMs: FAUCET_TIMEOUT_MS,
  });
  return res !== null && res.status === 200 && isObject(res.body) && res.body.funded === true;
}

/**
 * Makes two throwaway testnet keys in memory: a payer, funded by Friendbot (or by the
 * fund proxy if Friendbot cannot be reached), and an owner, created by the payer with
 * one createAccount transaction. The keys are returned to the caller and are never
 * stored or logged here. Throws FundingError.
 */
export async function createGuestKeys(opts: {
  horizonUrl: string;
  friendbotUrl: string;
  fundProxyUrl?: string;
  ownerStartXlm?: string;
  onStep?: (s: GuestKeysStep) => void;
  fetch?: typeof fetch;
}): Promise<{ owner: Keypair; payer: Keypair; fundingHash: string }> {
  const fetchImpl = getFetch(opts.fetch);
  opts.onStep?.("keys");
  const owner = Keypair.random();
  const payer = Keypair.random();

  opts.onStep?.("funding");
  // The money can arrive although the answer did not, so the account is asked each time
  // before the next step: a second request for a funded account is refused.
  const address = payer.publicKey();
  const arrived = () => accountExists(opts.horizonUrl, address, fetchImpl);
  let funded = (await friendbot(opts.friendbotUrl, address, fetchImpl)) || (await arrived());
  if (!funded && opts.fundProxyUrl) {
    funded = (await fundProxy(opts.fundProxyUrl, address, fetchImpl)) || (await arrived());
  }
  if (!funded) throw new FundingError("friendbot");

  const horizon = new Horizon.Server(opts.horizonUrl, {
    allowHttp: opts.horizonUrl.startsWith("http://"),
  });
  try {
    const source = await horizon.loadAccount(payer.publicKey());
    const tx = new TransactionBuilder(source, {
      fee: BASE_FEE,
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(
        Operation.createAccount({
          destination: owner.publicKey(),
          startingBalance: opts.ownerStartXlm ?? "5",
        }),
      )
      .setTimeout(180)
      .build();
    tx.sign(payer);
    const { hash } = await submitPayment(horizon, tx);
    return { owner, payer, fundingHash: hash };
  } catch (err) {
    throw new FundingError("create_account", err instanceof PaymentError ? err.codes : ["network"]);
  }
}
