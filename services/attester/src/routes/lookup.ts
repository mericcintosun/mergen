import { tryToE164 } from "@mergenpay/core";
import { Hono } from "hono";
import { z } from "zod";
import { chainOf } from "../chain";
import { deriveIdentifier } from "../derive";
import { rateLimited, readJson, UNAVAILABLE, type AppEnv } from "../http";
import { clientKey, waitBeforeAsking } from "@mergenpay/limits";
import { lookupByIdentifier, modeFor } from "../lookup";
import { lookupKeyOf } from "../settings";

/** Looking a number up, by the number itself (server path) or by its identifier (blind path). */

/**
 * A number in the one way it is written ("+" and digits), that can exist in its country: the
 * same check the SDK makes before it asks. Anything else has no identifier worth looking for.
 */
const isNumber = (text: string) => tryToE164(text) === text;
const HEX64 = /^[0-9a-f]{64}$/;
/** `shared`: the caller can pay one customer inside a shared account (see ../shared-account.ts). */
const lookupBody = z.object({ number: z.string(), shared: z.boolean().optional() });

const tooMany = (retryAfter: number) => ({ status: "rate_limited", ...rateLimited(retryAfter) });

export const lookupRoutes = new Hono<AppEnv>();

// The number arrives in the POST body, so this service sees it. It is not logged or stored.
lookupRoutes.post("/v1/lookup", async (c) => {
  const parsed = lookupBody.safeParse(await readJson(c.req.raw));
  if (!parsed.success || !isNumber(parsed.data.number)) {
    return c.json({ error: "invalid_number" }, 400);
  }
  const wait = waitBeforeAsking(clientKey(c.req.raw.headers));
  if (wait) return c.json(tooMany(wait), 429);

  const key = lookupKeyOf(c.env);
  if (!key) return c.json(UNAVAILABLE, 503);
  const mode = modeFor(c.env, chainOf(c.env), key);
  const identifier = deriveIdentifier(parsed.data.number, mode, key);
  const { shared } = parsed.data;
  const { code, body } = await lookupByIdentifier(c.env, identifier, key, { shared });
  return c.json(body, code);
});

// Only the identifier arrives, and the record never includes the number.
lookupRoutes.get("/v1/records/:identifier", async (c) => {
  const identifier = c.req.param("identifier");
  if (!HEX64.test(identifier)) return c.json({ error: "invalid_identifier" }, 400);
  const wait = waitBeforeAsking(clientKey(c.req.raw.headers));
  if (wait) return c.json(tooMany(wait), 429);

  const key = lookupKeyOf(c.env);
  if (!key) return c.json(UNAVAILABLE, 503);
  const { code, body } = await lookupByIdentifier(c.env, identifier, key);
  return c.json(body, code);
});
