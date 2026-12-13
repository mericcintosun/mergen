// The function behind /svc/*, /address and /.well-known/stellar.toml on the hosted deployment
// (vercel.json sends those paths here). All of it lives in services/hosted; the build bundles
// that package into the one file imported below.
import gateway from "../services/hosted/dist/vercel.mjs";

export default {
  fetch(request) {
    return gateway.fetch(request);
  },
};
