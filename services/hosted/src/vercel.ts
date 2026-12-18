import { createGateway } from "./gateway";

/** The files in contracts/deployments by name, put here by the build (tsdown.config.ts). */
declare const __DEPLOYMENTS__: Readonly<Record<string, unknown>>;

/**
 * Vercel Function entry: a web-standard fetch handler. The build bundles this file into
 * dist/vercel.mjs, and api/svc.js at the repo root hands every request to it.
 */
const gateway = createGateway(process.env, __DEPLOYMENTS__);

export default {
  fetch(request: Request): Promise<Response> {
    return gateway(request);
  },
};
