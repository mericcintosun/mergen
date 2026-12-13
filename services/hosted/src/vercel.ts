import { createGateway } from "./gateway";

/**
 * Vercel Function entry: a web-standard fetch handler. The build bundles this file into
 * dist/vercel.mjs, and api/svc.js at the repo root hands every request to it.
 */
const gateway = createGateway(process.env);

export default {
  fetch(request: Request): Promise<Response> {
    return gateway(request);
  },
};
