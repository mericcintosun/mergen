import {
  Asset,
  Horizon,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  type xdr,
} from "@stellar/stellar-sdk";
import { INCLUSION_FEE } from "./contract-call";
import { RPC_TIMEOUT_MS, soonest } from "./rpc";
import { freshAccount, markMade } from "./sequence";
import { classicAsset, type PayAsset } from "./checked-payment";
import { getFetch, isObject, joinUrl, requestJson } from "./http";
import { PaymentError, submitPayment } from "./payments";

/**
 * Stellar testnet endpoints. Every function in this package is for the test network unless
 * it is given another network's passphrase.
 */
export const TESTNET = Object.freeze({
  networkPassphrase: Networks.TESTNET,
  horizonUrl: "https://horizon-testnet.stellar.org",
  rpcUrl: "https://soroban-testnet.stellar.org",
  friendbotUrl: "https://friendbot.stellar.org",
  explorerUrl: "https://stellar.expert/explorer/testnet",
});

/**
 * Stellar's main network, where money is real. Nothing in this package uses it unless it is
 * asked to. SDF runs no public Soroban RPC for it: these are two of the public ones that
 * other companies run, and a caller may use any other.
 */
export const MAINNET = Object.freeze({
  networkPassphrase: Networks.PUBLIC,
  horizonUrl: "https://horizon.stellar.org",
  rpcUrls: Object.freeze(["https://mainnet.sorobanrpc.com", "https://rpc.lightsail.network"]),
  explorerUrl: "https://stellar.expert/explorer/public",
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

/** Where test money comes from. */
export type FundingSource = {
  horizonUrl: string;
  friendbotUrl: string;
  /** Asked when Friendbot cannot be reached from here. */
  fundProxyUrl?: string;
  fetch?: typeof fetch;
};

/**
 * Asks the faucet to give an address free test XLM, and says whether the account is there
 * afterwards. Testnet only. An account that exists already counts, whatever the faucet says.
 */
export async function fundAccount(opts: FundingSource & { address: string }): Promise<boolean> {
  const fetchImpl = getFetch(opts.fetch);
  const { address } = opts;
  // The money can arrive although the answer did not, so the account is asked each time
  // before the next step: a second request for a funded account is refused.
  const arrived = () => accountExists(opts.horizonUrl, address, fetchImpl);
  const proxy = opts.fundProxyUrl;
  const there =
    (await friendbot(opts.friendbotUrl, address, fetchImpl)) ||
    (await arrived()) ||
    (proxy !== undefined && ((await fundProxy(proxy, address, fetchImpl)) || (await arrived())));
  // The next server to answer may be a ledger behind, and say that there is no such account.
  if (there) markMade(Networks.TESTNET, address);
  return there;
}

/** How much test XLM is changed into test dollars for the payer. */
const DOLLARS_FROM_XLM = "250";
/** The market may move a little between the question and the trade. */
const SLIPPAGE = 0.95;

/**
 * The trade on testnet's own market that gives `account` some of an issued test asset. The
 * account needs a line for it first. Null when nobody is selling it right now.
 */
export async function buyTestDollars(
  horizon: Horizon.Server,
  account: string,
  dollars: PayAsset,
): Promise<xdr.Operation | null> {
  try {
    const asset = classicAsset(dollars);
    const found = await soonest(() =>
      horizon.strictSendPaths(Asset.native(), DOLLARS_FROM_XLM, [asset]).call(),
    );
    const best = [...found.records].sort(
      (a, b) => Number(b.destination_amount) - Number(a.destination_amount),
    )[0];
    const least = best ? Number(best.destination_amount) * SLIPPAGE : 0;
    if (!best || least < 1) return null;
    return Operation.pathPaymentStrictSend({
      sendAsset: Asset.native(),
      sendAmount: DOLLARS_FROM_XLM,
      destination: account,
      destAsset: asset,
      destMin: least.toFixed(7),
      path: best.path.map((step) =>
        step.asset_type === "native"
          ? Asset.native()
          : new Asset(step.asset_code, step.asset_issuer),
      ),
    });
  } catch {
    return null;
  }
}

/**
 * Makes two throwaway testnet keys in memory: a payer, funded by Friendbot (or by the
 * fund proxy if Friendbot cannot be reached), and an owner, created by the payer with
 * one createAccount operation. With `dollars` set, the payer also gets some of that test
 * asset in the same transaction, when testnet's market has any; `dollars` in the answer says
 * whether it did. The keys are returned to the caller and are never stored or logged here.
 * Throws FundingError.
 */
export async function createGuestKeys(
  opts: FundingSource & {
    ownerStartXlm?: string;
    dollars?: PayAsset;
    onStep?: (s: GuestKeysStep) => void;
  },
): Promise<{ owner: Keypair; payer: Keypair; fundingHash: string; dollars: boolean }> {
  opts.onStep?.("keys");
  const owner = Keypair.random();
  const payer = Keypair.random();
  const address = payer.publicKey();

  opts.onStep?.("funding");
  if (!(await fundAccount({ ...opts, address }))) throw new FundingError("friendbot");

  const horizon = new Horizon.Server(opts.horizonUrl, {
    allowHttp: opts.horizonUrl.startsWith("http://"),
  });
  // By itself, it waits for an answer for good.
  horizon.httpClient.defaults.timeout = RPC_TIMEOUT_MS;
  const createOwner = Operation.createAccount({
    destination: owner.publicKey(),
    startingBalance: opts.ownerStartXlm ?? "5",
  });
  const submit = async (operations: xdr.Operation[]): Promise<string> => {
    const networkPassphrase = Networks.TESTNET;
    const read = () => soonest(() => horizon.loadAccount(address));
    const source = await freshAccount(read, networkPassphrase, address);
    const builder = new TransactionBuilder(source, { fee: INCLUSION_FEE, networkPassphrase });
    for (const operation of operations) builder.addOperation(operation);
    const tx = builder.setTimeout(180).build();
    tx.sign(payer);
    const { hash } = await submitPayment(horizon, tx);
    markMade(networkPassphrase, owner.publicKey());
    return hash;
  };

  const { dollars } = opts;
  const buy = dollars ? await buyTestDollars(horizon, address, dollars) : null;
  if (dollars && buy) {
    const line = Operation.changeTrust({ asset: classicAsset(dollars) });
    try {
      const fundingHash = await submit([createOwner, line, buy]);
      return { owner, payer, fundingHash, dollars: true };
    } catch (err) {
      // The network refused it, so nothing happened. The wallet can do without dollars.
      const refused = err instanceof PaymentError && err.codes.includes("tx_failed");
      if (!refused) throw asFundingError(err);
    }
  }
  try {
    return { owner, payer, fundingHash: await submit([createOwner]), dollars: false };
  } catch (err) {
    throw asFundingError(err);
  }
}

function asFundingError(err: unknown): FundingError {
  return new FundingError("create_account", err instanceof PaymentError ? err.codes : ["network"]);
}
