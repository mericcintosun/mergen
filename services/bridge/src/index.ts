import { handle } from "./app";

/**
 * Cloudflare Workers entry for the wallet address service. The service itself (app.ts) does
 * not depend on Workers.
 */
export default {
  fetch: (req, env) => handle(req, env),
} satisfies ExportedHandler<Env>;
