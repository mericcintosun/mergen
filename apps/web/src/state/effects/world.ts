/** What the app reads now and then: the live rates. */
import type { Shared } from "./context";

export function createWorldEffects({ dispatch, config, sdk }: Shared) {
  /** How many dollars an XLM, a euro or a lira is worth. Without an answer, none is shown. */
  async function readRates(): Promise<void> {
    const rates = await sdk.fetchRates({ attesterUrl: config.attesterUrl }).catch(() => null);
    if (rates) dispatch({ type: "RATES_READ", rates });
  }

  return { readRates };
}
