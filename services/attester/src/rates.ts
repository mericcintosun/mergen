import { MAINNET, TESTNET } from "@mergenpay/sdk";
import { iso } from "./http";
import { Reflector, type Price } from "./reflector";

/**
 * What one unit of XLM and of some currencies is worth in dollars, for showing an amount in
 * the reader's own money. Read from Reflector on Stellar and kept for five minutes, because
 * that is how often Reflector changes it and because public servers limit how often they can
 * be asked.
 *
 * Two feeds, and only ever read:
 * - XLM from the feed on the TEST network. The pay contract there checks payments against the
 *   same feed, so what is shown is what is checked.
 * - currencies from the feed on the MAIN network, because the test network's has only a few of
 *   them. Nothing is sent there.
 *
 * A price that is missing or too old is left out. None is ever made up.
 */

const XLM_FEED = "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63";
const CURRENCY_FEED = "CBKGPWGKSKZF52CFHMTRR23TBWTPMRDIYZ4O2P5VS65BMHYH4DXMCJZC";
/** One question each, so only the ones the app shows: the Americas, Türkiye, Asia and Europe. */
const CURRENCIES = [
  ...["BRL", "MXN", "ARS", "COP", "CLP", "PEN", "CAD"],
  ...["TRY", "EUR", "GBP"],
  ...["PHP", "INR", "JPY", "KRW", "NGN"],
];

const KEEP_MS = 5 * 60_000;
/** After a try that failed, the feed is left alone for a moment. */
const RETRY_MS = 20_000;
/** The pay contract refuses a price older than 15 minutes, so none is shown either. */
const XLM_MAX_AGE_S = 900;
/** Currencies are only shown, never charged, and they move less. */
const CURRENCY_MAX_AGE_S = 3600;

/** When the prices of one feed were set by Reflector, and when this service read them. */
export type ReadAt = { pricedAt: string; readAt: string };

export type Rates = {
  /** When the oldest of the two groups was priced. */
  at: string;
  /** US dollars for one unit: `dollarsPer.TRY` is what one Turkish lira is worth. */
  dollarsPer: Record<string, number>;
  /** Null when that feed has nothing to say. */
  groups: { xlm: ReadAt | null; currencies: ReadAt | null };
};

/** One feed and the prices that were last read from it. */
class Group {
  private prices = new Map<string, Price>();
  private readAt = 0;
  private triedAt = Number.NEGATIVE_INFINITY;
  private reading: Promise<void> | null = null;

  constructor(
    private readonly feed: Reflector,
    private readonly symbols: readonly string[],
    private readonly maxAgeS: number,
  ) {}

  /** The prices that are good now, after reading them again when it is time to. */
  async current(now: number): Promise<{ prices: Map<string, Price>; when: ReadAt } | null> {
    const due = now - this.readAt >= KEEP_MS && now - this.triedAt >= RETRY_MS;
    // Everybody who comes while the feed is being read waits for that one reading.
    if (due && !this.reading) this.reading = this.read(now).finally(() => (this.reading = null));
    if (this.reading) await this.reading;

    const young = (price: Price) => now / 1000 - price.at <= this.maxAgeS;
    const prices = new Map([...this.prices].filter(([, price]) => young(price)));
    if (prices.size === 0) return null;
    const oldest = Math.min(...[...prices.values()].map((price) => price.at));
    return { prices, when: { pricedAt: iso(oldest * 1000), readAt: iso(this.readAt) } };
  }

  private async read(now: number): Promise<void> {
    this.triedAt = now;
    try {
      const prices = await this.feed.newest(this.symbols);
      if (prices.size === 0) return;
      // A currency that could not be read this time keeps the price it had, until that is old.
      this.prices = new Map([...this.prices, ...prices]);
      this.readAt = now;
    } catch {
      // Nobody answered. What was read before stays in use until it is too old.
    }
  }
}

export class RateBoard {
  private readonly xlm: Group;
  private readonly currencies: Group;

  constructor(testnetRpcUrls: readonly string[]) {
    const xlmFeed = new Reflector({
      contractId: XLM_FEED,
      networkPassphrase: TESTNET.networkPassphrase,
      rpcUrls: testnetRpcUrls,
    });
    const currencyFeed = new Reflector({
      contractId: CURRENCY_FEED,
      networkPassphrase: MAINNET.networkPassphrase,
      rpcUrls: MAINNET.rpcUrls,
    });
    this.xlm = new Group(xlmFeed, ["XLM"], XLM_MAX_AGE_S);
    this.currencies = new Group(currencyFeed, CURRENCIES, CURRENCY_MAX_AGE_S);
  }

  /** The rates that can be vouched for now, or null when there are none. */
  async now(now = Date.now()): Promise<Rates | null> {
    const [xlm, currencies] = await Promise.all([
      this.xlm.current(now),
      this.currencies.current(now),
    ]);
    const groups = [xlm, currencies].filter((group) => group !== null);
    if (groups.length === 0) return null;
    const dollarsPer = Object.fromEntries(
      groups.flatMap(({ prices }) => [...prices].map(([symbol, { dollars }]) => [symbol, dollars])),
    );
    const at = groups.map(({ when }) => when.pricedAt).sort()[0]!;
    return {
      at,
      dollarsPer,
      groups: { xlm: xlm?.when ?? null, currencies: currencies?.when ?? null },
    };
  }
}
