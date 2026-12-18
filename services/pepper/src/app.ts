import { Hono } from "hono";
import {
  BadPointError,
  bytesToHex,
  evaluate,
  G1_BYTES,
  hexToBytes,
  publicKeyHex,
  type LookupKey,
} from "@mergenpay/core";
import { clientKey, waitBeforeAsking } from "@mergenpay/limits";
import { z } from "zod";
import { lookupKeyOf, type KeyEnv } from "./key";

/**
 * Blind lookup service for the Mergen prototype.
 *
 * Receives a blinded point B (a random-looking G1 point, never the number) and returns
 * Z = k·B. The client checks Z against the public key, unblinds it and derives the record
 * identifier itself, so this service never sees a number, an identifier or a result.
 *
 * k is the host's own lookup key when LOOKUP_SECRET is set. Otherwise it is the PUBLISHED TEST
 * KEY from @mergenpay/core, with which anyone can recompute every identifier: it exists so the
 * blind path can run locally without a secret. GET /v1/key says which of the two is in use.
 * This service never logs a request URL or a body.
 *
 * Nothing here depends on one host: index.ts is the Cloudflare Workers entry, and
 * services/hosted runs the same app as a function next to the site.
 */

/**
 * What the service reads from its host. IDENTIFIER_MODE "hmac-dev" switches the blind path
 * off; the rest chooses the key (see key.ts).
 */
export type PepperEnv = KeyEnv & { IDENTIFIER_MODE?: string };

type AppEnv = { Bindings: PepperEnv };

const COMMON_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Cache-Control": "no-store",
};
const HEX_G1 = new RegExp(`^[0-9a-fA-F]{${G1_BYTES * 2}}$`);

const evaluateBody = z.object({ keyVersion: z.number().int(), blinded: z.string() });

const blindOff = (env: PepperEnv) => env.IDENTIFIER_MODE === "hmac-dev";

const app = new Hono<AppEnv>();

// CORS and no-store on every response, errors included. No logging middleware on purpose.
app.use(async (c, next) => {
  if (c.req.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        ...COMMON_HEADERS,
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "600",
      },
    });
  }
  await next();
  for (const [k, v] of Object.entries(COMMON_HEADERS)) c.res.headers.set(k, v);
});

app.notFound((c) => c.json({ error: "not_found" }, 404));
app.onError((_err, c) => c.json({ error: "unavailable" }, 503));

/** The public half of the key in use, and whether it is the published test key. */
const publicPart = (key: LookupKey) => ({
  keyVersion: key.keyVersion,
  publicKey: publicKeyHex(key),
  testKey: key.testKey,
});

app.get("/health", (c) => {
  const key = lookupKeyOf(c.env);
  if (!key) return c.json({ error: "unavailable" }, 503);
  return c.json({ ok: true, service: "pepper", ...publicPart(key) });
});

app.get("/v1/key", (c) => {
  const key = lookupKeyOf(c.env);
  if (!key || blindOff(c.env)) return c.json({ error: "unavailable" }, 503);
  return c.json(publicPart(key));
});

app.post("/v1/evaluate", async (c) => {
  const key = lookupKeyOf(c.env);
  if (!key || blindOff(c.env)) return c.json({ error: "unavailable" }, 503);
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return c.json({ error: "bad_point" }, 400);
  }
  const parsed = evaluateBody.safeParse(raw);
  if (!parsed.success) return c.json({ error: "bad_point" }, 400);
  if (parsed.data.keyVersion !== key.keyVersion) return c.json({ error: "bad_key_version" }, 400);
  if (!HEX_G1.test(parsed.data.blinded)) return c.json({ error: "bad_point" }, 400);

  const wait = waitBeforeAsking(clientKey(c.req.raw.headers));
  if (wait) return c.json({ error: "rate_limited", retryAfter: wait }, 429);

  try {
    const z = evaluate(hexToBytes(parsed.data.blinded), key.secretKey);
    return c.json({ evaluated: bytesToHex(z) });
  } catch (err) {
    if (err instanceof BadPointError) return c.json({ error: "bad_point" }, 400);
    throw err;
  }
});

export default app;
