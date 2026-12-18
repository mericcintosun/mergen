import { xdr } from "@stellar/stellar-sdk";
import { readContract, type ContractAt } from "./contract-read";

/**
 * Prices from Reflector, a price feed that lives in contracts on Stellar. Only its documented
 * interface is used (https://reflector.network/docs): `lastprice` gives one asset's newest
 * price in dollars, and there is no call that gives several.
 */

export type Price = {
  /** US dollars for one unit. */
  dollars: number;
  /** When Reflector set it, in unix seconds. It sets a new one every five minutes. */
  at: number;
};

const TIMEOUT_MS = 4_000;
/**
 * How long one reading goes on asking for further prices. With every server silent, asking for
 * each price to the end would take longer than a host waits for an answer. A price that was
 * not asked for this time keeps the value it had.
 */
const READING_MS = 6_000;
/** How many questions are open at once: public servers turn away whoever asks too quickly. */
const AT_ONCE = 4;

/** Assets outside Stellar go by their symbol: `Asset::Other("XLM")`. */
const bySymbol = (symbol: string) =>
  xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Other"), xdr.ScVal.scvSymbol(symbol)]);

export class Reflector {
  private decimals: number | null = null;

  constructor(private readonly feed: ContractAt) {}

  /**
   * The newest price of each symbol that the feed has one for. A symbol that could not be read
   * is left out. Throws NoAnswer when the feed could not be read at all.
   */
  async newest(symbols: readonly string[]): Promise<Map<string, Price>> {
    // Asked once: a feed counts in the same unit for as long as it lives.
    this.decimals ??= Number(await readContract(this.feed, "decimals", [], TIMEOUT_MS));
    const unit = 10 ** this.decimals;
    const prices = new Map<string, Price>();
    const left = [...symbols];
    const until = Date.now() + READING_MS;
    const worker = async () => {
      for (let symbol = left.shift(); symbol && Date.now() < until; symbol = left.shift()) {
        const price = await this.lastPrice(symbol, unit);
        if (price) prices.set(symbol, price);
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, worker));
    return prices;
  }

  private async lastPrice(symbol: string, unit: number): Promise<Price | null> {
    try {
      const value = await readContract(this.feed, "lastprice", [bySymbol(symbol)], TIMEOUT_MS);
      const { price, timestamp } = (value ?? {}) as { price?: unknown; timestamp?: unknown };
      const dollars = Number(price) / unit;
      const at = Number(timestamp);
      return dollars > 0 && Number.isFinite(dollars) && at > 0 ? { dollars, at } : null;
    } catch {
      return null;
    }
  }
}
