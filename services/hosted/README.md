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

|                           | Test network (the demo)                                                                                            | Main network                                                                                      |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| `MERGEN_NETWORK`          | not set, or `testnet`                                                                                              | `mainnet`                                                                                         |
| Address                   | https://mergen-pi.vercel.app                                                                                       | https://mergenpay.vercel.app                                                                      |
| Described by              | [vercel.json](../../vercel.json)                                                                                   | [vercel.mainnet.json](../../vercel.mainnet.json)                                                  |
| Serves                    | The site, the app and the services                                                                                 | The services, and [one plain page](mainnet-site/index.html) for a person who opens it             |
| Number service            | Everything in [its guide](../attester/README.md#endpoints)                                                         | Lookups only. It holds no signing key, and vouchers, claims, funding, rates and orders answer 404 |
| Lookup key                | The one its directory was created with (see [Deployments](#which-contracts))                                       | One of its own, always                                                                            |
| Whose word counts         | Its own key's for made-up numbers, and a contract's for real ones ([why](../attester/README.md#whose-word-counts)) | Its attester's, for every number                                                                  |
| A wallet's lookup         | Answers with the memo `TESTNET`                                                                                    | Answers without a memo                                                                            |
| When a setting is missing | Without `ATTESTER_SECRET` the number service answers 503; the other two still answer                               | Every service path answers 503. It never falls back to the test key or the test network           |

Any other value of `MERGEN_NETWORK` is taken for a mistake, and every service path answers 503.

How the contracts and the number get to the main network is in [scripts/mainnet](../../scripts/mainnet/README.md).

### Which contracts

On the test network `MERGEN_DEPLOYMENT` names the contracts a host works with. Each name is a file that `pnpm chain:deploy` wrote, and the build puts both into the function.

| `MERGEN_DEPLOYMENT`     | File                                 | Lookup key                                             | Who vouches for real numbers                                                                                                            |
| ----------------------- | ------------------------------------ | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| `demo`: the public site | `contracts/deployments/demo.json`    | A secret of the host's own, version 1                  | A contract that goes by what Telegram has signed                                                                                        |
| `sandbox`, the default  | `contracts/deployments/sandbox.json` | The published test key, version 0, which hides nothing | A contract that goes by a pretend Telegram. Its secret key is published, so a link proves nothing. No real person's number belongs here |

A directory is created for one lookup key, whose public half is in the file. With another key every number would be looked for in the wrong place. So a host whose `LOOKUP_SECRET` and `LOOKUP_KEY_VERSION` do not fit its file answers 503 on every path, and so does one whose file is missing or malformed. It never falls back to the other deployment.

The demo's file names one contract more, `practice`, for [the practice login](../../docs/ARCHITECTURE.md#the-practice-login). It believes a key that everybody knows. So the number service and the address lookup take its word for +1 212 555 0100 to 0199 and for no other number. A file in which it stands in the place of the contract for real numbers as well counts as malformed. The sandbox has no such contract.

A host can work with a directory of its own instead: set `DIRECTORY_CONTRACT_ID`. Then its lookup key is its own business as well, and so are the other contracts, because ours belong to our directory. Without a `TELEGRAM_ATTESTER`, the word of the host's own attester is then for every number.

## How it differs from local development

- **Records are always on Stellar.** This host has no stand-in store. Without the directory contract and an attester, the number service answers 503 on every path.
- **No network hop between services.** The wallet address service asks the number service inside the same process.
- **Wallet addresses belong to the domain of the request.** `stellar.toml` and the address lookup answer for the host the request came to (`x-forwarded-host` when the platform sets it), so every domain of a deployment works. `FEDERATION_DOMAIN` and `PUBLIC_ORIGIN` pin one domain instead.
- **Limits count the address the platform reports.** The client address is `x-real-ip`, then the first entry of `x-forwarded-for`. A `cf-connecting-ip` header sent by a client is replaced, so a client cannot choose its own counter. The counters live in the memory of each function instance: they reset on a cold start and are not shared between instances.
- **The handler logs nothing, and the host logs requests.** Any failure inside the handler becomes 503 `{ "error": "unavailable" }`, without a log line. The host keeps its own request log for the function, which this code does not control. A wallet's `GET /address` carries the phone number in the query string, as SEP-0002 defines the lookup, so the host's log can hold it, a real one as well. The app's own check after an unlink uses a POST with the number in the body, and only for a made-up number.
- **No service here is told a real number when somebody links it.** The person's own device proves it to a contract on Stellar ([how](../../docs/ARCHITECTURE.md#proving-a-real-number)), and the blind lookup service is asked without the number. These services see a real number only when somebody asks who it leads to: with `POST /svc/attester/v1/lookup`, or with a wallet address.

## Example

`src/vercel.ts` is the whole entry point:

```ts
import { createGateway } from "./gateway";

/** The files in contracts/deployments by name, put here by the build (tsdown.config.ts). */
declare const __DEPLOYMENTS__: Readonly<Record<string, unknown>>;

const gateway = createGateway(process.env, __DEPLOYMENTS__);

export default {
  fetch(request: Request): Promise<Response> {
    return gateway(request);
  },
};
```

`gateway(new Request("https://example.org/svc/pepper/health"))` resolves to a 200 response with `{ "ok": true, "service": "pepper", "keyVersion": 0, "publicKey": "b631…", "testKey": true }`.

## Deployment

The files that describe the deployment are at the repository root.

1. [vercel.json](../../vercel.json) installs with `pnpm install --frozen-lockfile` and builds with `pnpm --filter @mergenpay/hosted run build:all`.
2. [scripts/build-all.mjs](scripts/build-all.mjs) builds the shared packages (`pnpm build:packages`), then the site into `apps/web/dist`, then this package into one file, `dist/vercel.mjs`, with every dependency bundled. It gives the site its public settings, unless they are already set: `VITE_MERGEN_DEPLOYMENT` is the deployment's name, `VITE_RPC_URL` comes from its file, and `VITE_DIRECTORY_ATTESTER` is the address of `ATTESTER_SECRET` when the build can read that variable, or the attester in the file otherwise.
3. [api/svc.js](../../api/svc.js) is the function. It imports `dist/vercel.mjs` and passes every request to it.
4. `vercel.json` rewrites `/svc/*`, `/address` and `/.well-known/stellar.toml` to that function, with the public path in a `__path` query field, and nothing else. The site build writes one HTML file per page, `cleanUrls` serves each without its extension, and any other path gets `404.html` with status 404. It also sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` and `Referrer-Policy: no-referrer` on every response. `/practice-login` is a page like the others, and it also gets `X-Robots-Tag: noindex`, as the app does. `vercel.json` sets no `Cache-Control` on `/svc/*`: the services say it themselves, `no-store` on everything except the live rates.

[.vercelignore](../../.vercelignore) keeps `.dev.vars*`, `.demo.vars*` and `.env*` out of the upload. `vercel.json` sets the security headers, a Content-Security-Policy among them.

### The main network's host

[vercel.mainnet.json](../../vercel.mainnet.json) is its `vercel.json`. The function and the rewrites are the same. The build is `pnpm --filter @mergenpay/hosted run build:mainnet`, which leaves the site out, and the page in [mainnet-site](mainnet-site) is served in its place. That page needs no script, and its Content-Security-Policy allows only its own style sheet and icon.

Vercel's build reads `vercel.json`. So this host has to be deployed from a copy of the code in which `vercel.mainnet.json` has taken the place of `vercel.json`, and to a Vercel project of its own. Step 5 of [scripts/mainnet](../../scripts/mainnet/README.md) does that. If the wrong file is in place, `build-all.mjs` sees `MERGEN_NETWORK=mainnet` and stops the build. It stops the other way round as well: `build:mainnet` runs only where `MERGEN_NETWORK` is `mainnet`, because without that setting the services would answer as the test network's, with the published test key.

## Settings

These are read from the host's environment.

| Name                                 | Test network                                               | Main network                        | Purpose                                                                                                                                                                                    |
| ------------------------------------ | ---------------------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `MERGEN_NETWORK`                     | not set, or `testnet`                                      | `mainnet`                           | Which network this host is for                                                                                                                                                             |
| `ATTESTER_SECRET`                    | **required, a secret**                                     | never read                          | The attester key, which signs vouchers for made-up numbers (see below)                                                                                                                     |
| `MERGEN_DEPLOYMENT`                  | `sandbox`; `demo` on the public site                       | not used                            | Which contracts (see [above](#which-contracts)). The build reads it too.                                                                                                                   |
| `ATTESTER_ADDRESS`                   | not needed: it follows from the key                        | required                            | The attester's public address. On the main network, only records it vouched for are read.                                                                                                  |
| `DIRECTORY_CONTRACT_ID`              | `directory` in the deployment's file                       | required                            | The directory contract                                                                                                                                                                     |
| `MANDATE_CONTRACT_ID`                | `mandate` in the deployment's file                         | not used                            | The contract that keeps standing orders                                                                                                                                                    |
| `LOOKUP_SECRET`                      | **a secret, required with `demo`**; not set with `sandbox` | **required, a secret**              | The secret of the lookup key: 64 hex characters                                                                                                                                            |
| `LOOKUP_KEY_VERSION`                 | `1` with `demo`; not set with `sandbox`                    | required                            | The version of that key, a whole number from 1                                                                                                                                             |
| `TELEGRAM_ATTESTER`                  | `telegram` in the deployment's file                        | not used                            | The contract that vouches for real numbers. With it, the attester's word is for made-up numbers only. While it is malformed, the number service and the wallet address service answer 503. |
| `PRACTICE_ATTESTER`                  | `practice` in the deployment's file                        | not used                            | The contract behind the practice login. Its word is for +1 212 555 0100 to 0199 only. While it is malformed, or the same as `TELEGRAM_ATTESTER`, those two services answer 503.            |
| `RPC_URL`                            | `rpcUrl` in the deployment's file                          | `https://mainnet.sorobanrpc.com`    | Soroban RPC                                                                                                                                                                                |
| `RPC_URL_FALLBACK`                   | not set                                                    | `https://rpc.lightsail.network`     | A second Soroban RPC, asked once when the first one cannot answer                                                                                                                          |
| `DEMO_TTL_HOURS`                     | `168`                                                      | not used                            | How long a demo link lasts                                                                                                                                                                 |
| `FRIENDBOT_URL`                      | `https://friendbot.stellar.org`                            | not used                            | Where the number service's funding proxy sends its request                                                                                                                                 |
| `AUTH_V2`                            | `true`                                                     | not used                            | The form of the voucher's signature (see the number service)                                                                                                                               |
| `FEDERATION_DOMAIN`, `PUBLIC_ORIGIN` | the host and origin of each request                        | the host and origin of each request | Pin the wallet address service to one domain                                                                                                                                               |

On the test network the site must be built for the attester that `ATTESTER_SECRET` belongs to. The build takes care of that when it can read this variable; otherwise the key must belong to the attester in the deployment's file. A test network host with `ATTESTER_ADDRESS` and no `ATTESTER_SECRET` answers lookups and gives no vouchers.

Set the two secrets in the host's secret settings. Never commit one, print it or put it on a command line. Neither reaches an answer or a log line of this handler.

## Test

```sh
pnpm --filter @mergenpay/hosted test       # 61 tests
pnpm --filter @mergenpay/hosted typecheck
pnpm --filter @mergenpay/hosted build      # writes dist/vercel.mjs
```

The tests run in Node with a fake Soroban RPC. They cover the number service (health without the key in it, a voucher, a lookup in the contract, 503 without the key), the blind lookup service and the address its limit counts, the wallet address service (the request's own domain, a pinned domain, the GET and the POST lookups, the uniform 404, the 503) and the routing of rewritten paths. They cover which contracts a host works with, and that it answers nothing with a lookup key that does not fit them. They cover whose word counts for a number, in an app and in any wallet, that a record of the practice contract counts for its hundred numbers only, and that no old setting brings a way to vouch for a real number back. For the main network they cover a wallet's lookup without a memo, the lookup key and the second RPC, that nothing is signed or handed out, the 503 on every service path until all settings are there, and that `vercel.mainnet.json` and its page fit together.
