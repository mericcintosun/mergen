/** Small things the app reads once or now and then: the live rates, and what is switched on. */
import { joinUrl, type Shared } from "./context";

export function createWorldEffects(shared: Shared) {
  const { dispatch, config, sdk } = shared;

  /** How many dollars an XLM, a euro or a lira is worth. Without an answer, none is shown. */
  async function readRates(): Promise<void> {
    const rates = await sdk.fetchRates({ attesterUrl: config.attesterUrl }).catch(() => null);
    if (rates) dispatch({ type: "RATES_READ", rates });
  }

  /** Whether a person can prove a number of their own on this site. */
  async function readOptions(): Promise<void> {
    try {
      const res = await shared.fetch(joinUrl(config.attesterUrl, "/v1/options"), {
        signal: AbortSignal.timeout(8_000),
      });
      const options = (await res.json()) as { telegram?: unknown };
      dispatch({ type: "OPTIONS_READ", ownNumbers: options.telegram === true });
    } catch {
      // Made-up numbers are always there.
    }
  }

  return { readRates, readOptions };
}
