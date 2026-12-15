# services/hosted: the three services behind one handler

For a deployment that serves the site and the services from one origin. `createGateway` ([src/gateway.ts](src/gateway.ts)) takes a request and hands it to the [number service](../attester/README.md), the [blind lookup service](../pepper/README.md) or the [wallet address service](../bridge/README.md). All three run in the same process, from the same source that `pnpm dev` runs as three local Workers.

The browser calls the same paths as in local development, so the web app needs no setting to find them.

The code is made for [two deployments](#two-deployments): the demo on the test network, and a host on the main network that only answers lookups.

| Public path                 | Handled by                                                     |
| --------------------------- | -------------------------------------------------------------- |
| `/svc/attester/...`         | The number service                                             |
| `/svc/pepper/...`           | The blind lookup service                                       |
| `/svc/wallets/...`          | The wallet address service                                     |
| `/address`                  | The wallet address service, at the path wallets ask (SEP-0002) |
| `/.well-known/stellar.toml` | The wallet address service: where wallets learn that path      |
| Anything else               | 404 `{ "error": "not_found" }`                                 |

## Two deployments

`MERGEN_NETWORK` says which network a host is for.

|                           | Test network (the demo)                                                              | Main network                                                                            |
| ------------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| `MERGEN_NETWORK`          | not set, or `testnet`                                                                | `mainnet`                                                                               |
| Address                   | https://mergen-pi.vercel.app                                                         | https://mergenpay.vercel.app                                                            |
| Described by              | [vercel.json](../../vercel.json)                                                     | [vercel.mainnet.json](../../vercel.mainnet.json)                                        |
| Serves                    | The site, the app and the services                                                   | The services, and [one plain page](mainnet-site/index.html) for a person who opens it   |
| Number service            | Lookups, vouchers for demo numbers and the funding proxy                             | Lookups only. It holds no signing key, and the voucher and funding paths answer 404     |
| Lookup key                | The published test key, unless it is given one of its own                            | One of its own, always                                                                  |
| A wallet's lookup         | Answers with the memo `TESTNET`                                                      | Answers without a memo                                                                  |
| When a setting is missing | Without `ATTESTER_SECRET` the number service answers 503; the other two still answer | Every service path answers 503. It never falls back to the test key or the test network |

Any other value of `MERGEN_NETWORK` is taken for a mistake, and every service path answers 503.

How the contracts and the number get to the main network is in [scripts/mainnet](../../scripts/mainnet/README.md).

## How it differs from local development

- **Records are always on Stellar.** This host has no stand-in store. Without the directory contract and an attester, the number service answers 503 on every path.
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

`gateway(new Request("https://example.org/svc/pepper/health"))` resolves to a 200 response with `{ "ok": true, "service": "pepper", "keyVersion": 0, "publicKey": "b631…", "testKey": true }`.

## Deployment

The files that describe the deployment are at the repository root.

1. [vercel.json](../../vercel.json) installs with `pnpm install --frozen-lockfile` and builds with `pnpm --filter @mergen/hosted run build:all`.
2. [scripts/build-all.mjs](scripts/build-all.mjs) builds `@mergen/core` and `@mergen/sdk`, then the site into `apps/web/dist`, then this package into one file, `dist/vercel.mjs`, with every dependency bundled. It gives the site its three public settings, unless they are already set: `VITE_DIRECTORY_CONTRACT_ID` and `VITE_RPC_URL` from [contracts/testnet.json](../../contracts/testnet.json), and `VITE_DIRECTORY_ATTESTER` as the address of `ATTESTER_SECRET` when the build can read that variable, or the attester in `contracts/testnet.json` otherwise.
3. [api/svc.js](../../api/svc.js) is the function. It imports `dist/vercel.mjs` and passes every request to it.
4. `vercel.json` rewrites `/svc/*`, `/address` and `/.well-known/stellar.toml` to that function, with the public path in a `__path` query field, and nothing else. The site build writes one HTML file per page, `cleanUrls` serves each without its extension, and any other path gets `404.html` with status 404. It also sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` and `Referrer-Policy: no-referrer` on every response, and `Cache-Control: no-store` on the services.

[.vercelignore](../../.vercelignore) keeps `.dev.vars*` and `.env*` out of the upload. `vercel.json` sets the security headers, a Content-Security-Policy among them.

### The main network's host

[vercel.mainnet.json](../../vercel.mainnet.json) is its `vercel.json`. The function and the rewrites are the same. The build is `pnpm --filter @mergen/hosted run build:mainnet`, which leaves the site out, and the page in [mainnet-site](mainnet-site) is served in its place. That page needs no script, and its Content-Security-Policy allows only its own style sheet and icon.

Vercel's build reads `vercel.json`. So this host has to be deployed from a copy of the code in which `vercel.mainnet.json` has taken the place of `vercel.json`, and to a Vercel project of its own. Step 5 of [scripts/mainnet](../../scripts/mainnet/README.md) does that. If the wrong file is in place, `build-all.mjs` sees `MERGEN_NETWORK=mainnet` and stops the build.

## Settings

These are read from the host's environment.

| Name                                 | Test network                            | Main network                        | Purpose                                                              |
| ------------------------------------ | --------------------------------------- | ----------------------------------- | -------------------------------------------------------------------- |
| `MERGEN_NETWORK`                     | not set, or `testnet`                   | `mainnet`                           | Which network this host is for                                       |
| `ATTESTER_SECRET`                    | **required, a secret**                  | never read                          | The attester key, which signs vouchers (see below)                   |
| `ATTESTER_ADDRESS`                   | not needed: it follows from the key     | required                            | The attester's public address. Only records it vouched for are read. |
| `DIRECTORY_CONTRACT_ID`              | `directory` in `contracts/testnet.json` | required                            | The directory contract                                               |
| `LOOKUP_SECRET`                      | not set: the published test key         | **required, a secret**              | The secret of the lookup key: 64 hex characters                      |
| `LOOKUP_KEY_VERSION`                 | not set                                 | required                            | The version of that key, a whole number from 1                       |
| `RPC_URL`                            | `rpcUrl` in `contracts/testnet.json`    | `https://mainnet.sorobanrpc.com`    | Soroban RPC                                                          |
| `RPC_URL_FALLBACK`                   | not set                                 | `https://rpc.lightsail.network`     | A second Soroban RPC, asked once when the first one cannot answer    |
| `DEMO_TTL_HOURS`                     | `24`                                    | not used                            | How long a demo link lasts                                           |
| `FRIENDBOT_URL`                      | `https://friendbot.stellar.org`         | not used                            | Where the number service's funding proxy sends its request           |
| `AUTH_V2`                            | `true`                                  | not used                            | The form of the voucher's signature (see the number service)         |
| `FEDERATION_DOMAIN`, `PUBLIC_ORIGIN` | the host and origin of each request     | the host and origin of each request | Pin the wallet address service to one domain                         |

On the test network the site must be built for the attester that `ATTESTER_SECRET` belongs to. The build takes care of that when it can read this variable; otherwise the key must belong to the attester in `contracts/testnet.json`. A test network host with `ATTESTER_ADDRESS` and no `ATTESTER_SECRET` answers lookups and gives no vouchers.

Set the two secrets in the host's secret settings. Never commit one, print it or put it on a command line. Neither reaches an answer or a log line of this handler.

## Test

```sh
pnpm --filter @mergen/hosted test       # 34 tests
pnpm --filter @mergen/hosted typecheck
pnpm --filter @mergen/hosted build      # writes dist/vercel.mjs
```

The tests run in Node with a fake Soroban RPC. They cover the number service (health without the key in it, a voucher, a lookup in the contract, 503 without the key), the blind lookup service and the address its limit counts, the wallet address service (the request's own domain, a pinned domain, the GET and the POST lookups, the uniform 404, the 503) and the routing of rewritten paths. For the main network they cover a wallet's lookup without a memo, the lookup key and the second RPC, that nothing is signed or handed out, the 503 on every service path until all settings are there, and that `vercel.mainnet.json` and its page fit together.
