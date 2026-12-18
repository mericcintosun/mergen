import { TESTNET } from "@mergenpay/sdk";
import { Hono } from "hono";
import { chainOf } from "../chain";
import { NOT_FOUND, rateLimited, UNAVAILABLE, type AppEnv } from "../http";
import { clientKey, WindowLimiter } from "@mergenpay/limits";
import { RateBoard } from "../rates";
import { networkOf, type Settings } from "../settings";

/** Live rates, for showing an amount in the reader's own money. See ../rates.ts. */

const limit = new WindowLimiter(60, 60_000);
/**
 * Caches may keep the answer for five minutes, and hand out the last one for an hour while they
 * ask for a new one. The answer says when it was priced, so a reader can tell.
 */
const CACHE = "public, max-age=60, s-maxage=300, stale-while-revalidate=3600";

/** One board per test network server, shared by every request of this running copy. */
const boards = new Map<string, RateBoard>();

function boardOf(env: Settings): RateBoard {
  const chain = chainOf(env);
  const first = chain?.rpcUrl ?? (env.RPC_URL || TESTNET.rpcUrl);
  const urls = chain?.fallbackRpcUrl ? [first, chain.fallbackRpcUrl] : [first];
  const name = urls.join(" ");
  let board = boards.get(name);
  if (!board) boards.set(name, (board = new RateBoard(urls)));
  return board;
}

export const rateRoutes = new Hono<AppEnv>();

rateRoutes.get("/v1/rates", async (c) => {
  // The main network's host only answers lookups.
  if (networkOf(c.env) === "mainnet") return c.json(NOT_FOUND, 404);
  const wait = limit.take(clientKey(c.req.raw.headers));
  if (wait) return c.json(rateLimited(wait), 429);
  const rates = await boardOf(c.env).now();
  if (!rates) return c.json(UNAVAILABLE, 503);
  return c.json(rates, 200, { "Cache-Control": CACHE });
});
