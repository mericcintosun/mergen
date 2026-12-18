import { StrKey } from "@stellar/stellar-sdk";
import { Hono } from "hono";
import { z } from "zod";
import { canSign, chainOf } from "../chain";
import {
  INVALID_REQUEST,
  NOT_FOUND,
  rateLimited,
  readJson,
  UNAVAILABLE,
  type AppEnv,
} from "../http";
import { clientKey, WindowLimiter } from "@mergenpay/limits";
import { refusalOf, runOrder } from "../orders";
import { networkOf } from "../settings";

/** Triggering a standing order that is due. See ../orders.ts. Test network only. */

const U64_MAX = 2n ** 64n - 1n;
const callerLimit = new WindowLimiter(12, 60_000);
/** One order is due at most once in a while: asking again and again only costs fees. */
const orderLimit = new WindowLimiter(3, 60_000);
/**
 * Everyone together: how often the contract is asked whether an order is due, and how many
 * orders are then sent. Only an order that the contract does not refuse counts as sent, so
 * requests for orders that are not due cannot use up what is there for the ones that are.
 */
const askLimit = new WindowLimiter(600, 60_000);
const everyoneLimit = new WindowLimiter(60, 60_000);

/** The order's number, as a number or, beyond what JSON numbers can hold, as digits. */
const runBody = z.object({
  id: z
    .union([z.number().int().nonnegative(), z.string().regex(/^\d{1,20}$/)])
    .transform((value) => BigInt(value))
    .refine((value) => value <= U64_MAX),
});

export const orderRoutes = new Hono<AppEnv>();

orderRoutes.post("/v1/orders/run", async (c) => {
  const chain = chainOf(c.env);
  const mandateId = c.env.MANDATE_CONTRACT_ID?.trim() ?? "";
  const friendbotUrl = c.env.FRIENDBOT_URL;
  if (
    networkOf(c.env) !== "testnet" ||
    !canSign(chain) ||
    !StrKey.isValidContract(mandateId) ||
    !friendbotUrl
  ) {
    return c.json(NOT_FOUND, 404);
  }
  const parsed = runBody.safeParse(await readJson(c.req.raw));
  if (!parsed.success) return c.json(INVALID_REQUEST, 400);
  const { id } = parsed.data;
  const wait =
    callerLimit.take(clientKey(c.req.raw.headers)) ||
    orderLimit.take(String(id)) ||
    askLimit.take("everyone");
  if (wait) return c.json(rateLimited(wait), 429);

  const code = await refusalOf(chain, mandateId, id);
  if (code !== null) return c.json({ error: "refused", code }, 409);
  const full = everyoneLimit.take("everyone");
  if (full) return c.json(rateLimited(full), 429);

  // The answer can come before the transaction has been followed to its end. On Workers a
  // request's work ends with its answer, unless the runtime is asked to wait for it.
  const outlive = (work: Promise<unknown>) => {
    try {
      c.executionCtx.waitUntil(work);
    } catch {
      // A host without such a thing goes on working by itself.
    }
  };
  const outcome = await runOrder(chain, mandateId, id, friendbotUrl, outlive);
  switch (outcome.kind) {
    case "ran":
      return c.json({ ran: true, hash: outcome.hash });
    case "refused":
      return c.json({ error: "refused", code: outcome.code }, 409);
    case "unknown":
      return c.json({ error: "timeout", hash: outcome.hash }, 504);
    default:
      return c.json(UNAVAILABLE, 503);
  }
});
