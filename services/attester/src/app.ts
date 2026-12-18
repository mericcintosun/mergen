import { Hono } from "hono";
import { canSign, chainInfo, chainOf } from "./chain";
import { COMMON_HEADERS, NOT_FOUND, UNAVAILABLE, type AppEnv } from "./http";
import { demoRoutes } from "./routes/demo";
import { lookupRoutes } from "./routes/lookup";
import { orderRoutes } from "./routes/orders";
import { rateRoutes } from "./routes/rates";
import { telegramRoutes, telegramSetup } from "./routes/telegram";
import { lookupKeyOf, networkOf } from "./settings";
import { hasStandIn } from "./stand-in";

/**
 * The number service: it vouches that a number belongs to a wallet, and answers lookups.
 *
 *   routes/demo.ts      made-up numbers (+44 7700 900 000-999) and free test money
 *   routes/telegram.ts  a person's real number, proved with "Log in with Telegram"
 *   routes/lookup.ts    who a number leads to, by the number or by its identifier
 *   routes/rates.ts     what XLM and some currencies are worth in dollars
 *   routes/orders.ts    triggers a standing order that is due
 *
 * Records live in one of two places, chosen by configuration (see chain.ts):
 *
 * - On Stellar, in the directory contract. This service signs a voucher that lets one wallet
 *   register one number, and the wallet sends the transaction. Unlinking, and moving a number
 *   to another wallet, are the owner's own transactions and do not pass through here.
 * - In a local record store that stands in for the contract (a Durable Object). Claim and
 *   revoke requests are signed by the owner's Stellar key and handled here.
 *
 * On the main network it only answers lookups: it holds no key, hands out no numbers and has
 * no stand-in store (see settings.ts).
 *
 * This service never logs a request URL, a body, a number or an identifier.
 */

const app = new Hono<AppEnv>();

// CORS and no-store on every response, errors included; a route may set its own Cache-Control.
// No logging middleware on purpose.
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
  for (const [name, value] of Object.entries(COMMON_HEADERS)) {
    if (!c.res.headers.has(name)) c.res.headers.set(name, value);
  }
});

app.notFound((c) => c.json(NOT_FOUND, 404));
// Never logs the error: it may carry request data.
app.onError((_err, c) => c.json(UNAVAILABLE, 503));

app.get("/health", (c) => {
  const key = lookupKeyOf(c.env);
  const chain = chainOf(c.env);
  const network = networkOf(c.env);
  if (!key || (network === "mainnet" && !chain)) return c.json(UNAVAILABLE, 503);
  const { keyVersion } = key;
  return c.json({ ok: true, service: "attester", network, keyVersion, ...chainInfo(chain) });
});

/** Which ways of getting a number this host offers, so that an app can leave out the others. */
app.get("/v1/options", (c) =>
  c.json({
    demo: canSign(chainOf(c.env)) || hasStandIn(c.env),
    telegram: telegramSetup(c.env) !== null,
  }),
);

app.route("/", demoRoutes);
app.route("/", telegramRoutes);
app.route("/", lookupRoutes);
app.route("/", rateRoutes);
app.route("/", orderRoutes);

export default app;
