# services/hosted: the three services behind one handler

For a deployment that serves the site and the services from one origin. `createGateway` ([src/gateway.ts](src/gateway.ts)) takes a request and hands it to the [number service](../attester/README.md), the [blind lookup service](../pepper/README.md) or the [wallet address service](../bridge/README.md). All three run in the same process, from the same source that `pnpm dev` runs as three local Workers.

The browser calls the same paths as in local development, so the web app needs no setting to find them.

| Public path                 | Handled by                                                     |
| --------------------------- | -------------------------------------------------------------- |
| `/svc/attester/...`         | The number service                                             |
| `/svc/pepper/...`           | The blind lookup service                                       |
| `/svc/wallets/...`          | The wallet address service                                     |
| `/address`                  | The wallet address service, at the path wallets ask (SEP-0002) |
| `/.well-known/stellar.toml` | The wallet address service: where wallets learn that path      |
| Anything else               | 404 `{ "error": "not_found" }`                                 |

## How it differs from local development

- **Records are always on Stellar testnet.** This host has no stand-in store. Without the directory contract and the attester key, the number service answers 503 on every path; the other two services still answer.
- **No network hop between services.** The wallet address service asks the number service inside the same process.
- **Wallet addresses belong to the domain of the request.** `stellar.toml` and the address lookup answer for the host the request came to (`x-forwarded-host` when the platform sets it), so every domain of a deployment works. `FEDERATION_DOMAIN` and `PUBLIC_ORIGIN` pin one domain instead.
- **Limits count the address the platform reports.** The client address is `x-real-ip`, then the first entry of `x-forwarded-for`. A `cf-connecting-ip` header sent by a client is replaced, so a client cannot choose its own counter. The counters live in the memory of each function instance: they reset on a cold start and are not shared between instances.
- **The handler logs nothing, and the host logs requests.** Any failure inside the handler becomes 503 `{ "error": "unavailable" }`, without a log line. The host keeps its own request log for the function, which this code does not control. A wallet's `GET /address` carries the phone number in the query string, as SEP-0002 defines the lookup, so the host's log can hold it. The app's own check uses a POST with the number in the body.

## Example

`src/vercel.ts` is the whole entry point:

```ts
import { createGateway } from "./gateway";

const gateway = createGateway(process.env);

export default {
  fetch(request: Request): Promise<Response> {
    return gateway(request);
  },
};
```

`gateway(new Request("https://example.org/svc/pepper/health"))` resolves to a 200 response with `{ "ok": true, "service": "pepper", "testKey": true }`.

## Deployment

The files that describe the deployment are at the repository root.

1. [vercel.json](../../vercel.json) installs with `pnpm install --frozen-lockfile` and builds with `pnpm --filter @mergen/hosted run build:all`.
2. [scripts/build-all.mjs](scripts/build-all.mjs) builds `@mergen/core` and `@mergen/sdk`, then the site into `apps/web/dist`, then this package into one file, `dist/vercel.mjs`, with every dependency bundled. It gives the site its three public settings, unless they are already set: `VITE_DIRECTORY_CONTRACT_ID` and `VITE_RPC_URL` from [contracts/testnet.json](../../contracts/testnet.json), and `VITE_DIRECTORY_ATTESTER` as the address of `ATTESTER_SECRET` when the build can read that variable, or the attester in `contracts/testnet.json` otherwise.
3. [api/svc.js](../../api/svc.js) is the function. It imports `dist/vercel.mjs` and passes every request to it.
4. `vercel.json` rewrites `/svc/*`, `/address` and `/.well-known/stellar.toml` to that function, with the public path in a `__path` query field, and nothing else. The site build writes one HTML file per page, `cleanUrls` serves each without its extension, and any other path gets `404.html` with status 404. It also sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` and `Referrer-Policy: no-referrer` on every response, and `Cache-Control: no-store` on the services.

[.vercelignore](../../.vercelignore) keeps `.dev.vars*` and `.env*` out of the upload. `vercel.json` sets the security headers, a Content-Security-Policy among them.

## Settings

These are read from the host's environment. Only the first is a secret, and only the first is required.

| Name                                 | Default                                 | Purpose                                                                                                                                                                                                                       |
| ------------------------------------ | --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ATTESTER_SECRET`                    | none                                    | The attester key, which signs vouchers. The site must be built for the same attester. The build takes care of that when it can read this variable; otherwise the key must belong to the attester in `contracts/testnet.json`. |
| `DIRECTORY_CONTRACT_ID`              | `directory` in `contracts/testnet.json` | The directory contract                                                                                                                                                                                                        |
| `RPC_URL`                            | `rpcUrl` in `contracts/testnet.json`    | Soroban RPC                                                                                                                                                                                                                   |
| `DEMO_TTL_HOURS`                     | `24`                                    | How long a demo link lasts                                                                                                                                                                                                    |
| `FRIENDBOT_URL`                      | `https://friendbot.stellar.org`         | Where the number service's funding proxy sends its request                                                                                                                                                                    |
| `AUTH_V2`                            | `true`                                  | The form of the voucher's signature (see the number service)                                                                                                                                                                  |
| `FEDERATION_DOMAIN`, `PUBLIC_ORIGIN` | The host and origin of each request     | Pin the wallet address service to one domain                                                                                                                                                                                  |

Set the key in the host's secret settings. Never commit it, print it or put it on a command line.

## Test

```sh
pnpm --filter @mergen/hosted test       # 18 tests
pnpm --filter @mergen/hosted typecheck
pnpm --filter @mergen/hosted build      # writes dist/vercel.mjs
```

The tests run in Node with a fake Soroban RPC. They cover the number service (health without the key in it, a voucher, a lookup in the contract, 503 without the key), the blind lookup service and the address its limit counts, the wallet address service (the request's own domain, a pinned domain, the GET and the POST lookups, the uniform 404, the 503) and the routing of rewritten paths.
