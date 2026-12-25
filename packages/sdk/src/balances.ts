/** What a wallet holds, and test dollars for a wallet on the test network. */
import { Horizon, Networks, TransactionBuilder, type Transaction } from "@stellar/stellar-sdk";
import type { PayAsset } from "./checked-payment";
import { INCLUSION_FEE } from "./contract-call";
import { isMissing, soonest } from "./rpc";
import { freshAccount } from "./sequence";
import { buyTestDollars } from "./testnet";

/**
 * How much of XLM and of each asset in `assets` an account holds, by code, as decimal strings.
 * An asset it has no line for is "0". Null when the account does not exist. Throws when Horizon
 * cannot be reached.
 */
export async function readBalances(opts: {
  horizon: Horizon.Server;
  account: string;
  assets: readonly Pick<PayAsset, "code" | "issuer">[];
}): Promise<Record<string, string> | null> {
  let lines: Awaited<ReturnType<Horizon.Server["loadAccount"]>>["balances"];
  try {
    ({ balances: lines } = await soonest(() => opts.horizon.loadAccount(opts.account)));
  } catch (err) {
    if (isMissing(err)) return null;
    throw err;
  }
  const held = (asset: Pick<PayAsset, "code" | "issuer">) =>
    lines.find((line) =>
      asset.issuer === null
        ? line.asset_type === "native"
        : "asset_code" in line &&
          line.asset_code === asset.code &&
          line.asset_issuer === asset.issuer,
    )?.balance ?? "0";
  return Object.fromEntries(
    [{ code: "XLM", issuer: null }, ...opts.assets].map((asset) => [asset.code, held(asset)]),
  );
}

/**
 * A transaction that changes 250 test XLM of an account into test dollars, on the test
 * network's own market, ready to sign and submit. The account already has the line for them.
 * Null when nobody is selling any right now. Test network only.
 */
export async function prepareTestDollars(opts: {
  horizon: Horizon.Server;
  account: string;
  dollars: PayAsset;
}): Promise<Transaction | null> {
  const buy = await buyTestDollars(opts.horizon, opts.account, opts.dollars);
  if (!buy) return null;
  const { horizon, account } = opts;
  const networkPassphrase = Networks.TESTNET;
  const read = () => soonest(() => horizon.loadAccount(account));
  const source = await freshAccount(read, networkPassphrase, account);
  return new TransactionBuilder(source, { fee: INCLUSION_FEE, networkPassphrase })
    .addOperation(buy)
    .setTimeout(180)
    .build();
}
