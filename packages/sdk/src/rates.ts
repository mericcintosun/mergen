/**
 * What currencies are worth in dollars, for showing amounts and for working out how much XLM a
 * payment in dollars takes. The numbers come from Reflector, a price feed on Stellar.
 *
 * A rate shown on a screen is only information. What protects a payer is `worth` on the
 * payment itself: the pay contract reads the feed again and refuses when the amount is off.
 */
import { xdr } from "@stellar/stellar-sdk";
import { simulate } from "./contract-call";
import { TESTNET_DEPLOYMENT, settlePlaces, type Deployment, type Places } from "./deployment";
import { getFetch, isObject, joinUrl, requestJson } from "./http";

/** `dollarsPer.TRY` is how many dollars one lira is worth. A missing currency has no rate now. */
export type Rates = { at: string; dollarsPer: Record<string, number> };

/** The rates the number service keeps at hand. Null when there are none right now. */
export async function fetchRates(
  opts: Pick<Places, "deployment" | "attesterUrl"> & { fetch?: typeof fetch } = {},
): Promise<Rates | null> {
  const { attesterUrl } = settlePlaces(opts);
  const res = await requestJson(getFetch(opts.fetch), joinUrl(attesterUrl, "/v1/rates"), {
    method: "GET",
  });
  if (!res || res.status !== 200 || !isObject(res.body)) return null;
  const { at, dollarsPer } = res.body;
  if (typeof at !== "string" || !isObject(dollarsPer)) return null;
  const good = Object.entries(dollarsPer).filter(
    (entry): entry is [string, number] => typeof entry[1] === "number" && entry[1] > 0,
  );
  return good.length > 0 ? { at, dollarsPer: Object.fromEntries(good) } : null;
}

const DECIMALS = 7;

/**
 * How much of a currency `dollars` buys at a rate, rounded up to the seven decimals Stellar
 * has, so that the recipient never gets less than they were told. "5" at 0.1133 is "44.1306267".
 */
export function amountForDollars(dollars: string, dollarsPerUnit: number): string {
  const amount = Number(dollars) / dollarsPerUnit;
  if (!Number.isFinite(amount) || amount <= 0) throw new RangeError("not an amount");
  const unit = 10 ** DECIMALS;
  const units = BigInt(Math.ceil(Number((amount * unit).toPrecision(15))));
  const whole = units / BigInt(unit);
  const rest = (units % BigInt(unit)).toString().padStart(DECIMALS, "0").replace(/0+$/, "");
  return rest ? `${whole}.${rest}` : String(whole);
}

/**
 * What one unit of an asset is worth in dollars, read from the same feed the pay contract
 * checks a payment with. Null when the feed has no price for it.
 */
export async function readPrice(
  symbol: string,
  opts: { deployment?: Deployment; fetch?: typeof fetch } = {},
): Promise<{ dollars: number; at: string } | null> {
  const { prices, rpcUrl, networkPassphrase, attester } = opts.deployment ?? TESTNET_DEPLOYMENT;
  if (!prices) return null;
  const feed = { rpcUrl, networkPassphrase, contractId: prices, attester, fetch: opts.fetch };
  const asset = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Other"), xdr.ScVal.scvSymbol(symbol)]);
  const [last, decimals] = await Promise.all([
    simulate(feed, "lastprice", [asset]),
    simulate(feed, "decimals", []),
  ]);
  if (last.kind !== "value" || decimals.kind !== "value") return null;
  if (!isObject(last.value) || typeof decimals.value !== "number") return null;
  const { price, timestamp } = last.value;
  if (typeof price !== "bigint" || typeof timestamp !== "bigint" || price <= 0n) return null;
  return {
    dollars: Number(price) / 10 ** decimals.value,
    at: new Date(Number(timestamp) * 1000).toISOString(),
  };
}
