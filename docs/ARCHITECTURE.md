# Architecture

Mergen links a phone number to a Stellar wallet with a public record, so that someone who knows the number can find the wallet and pay it. This document describes how the prototype in this repository is built: its parts, what travels between them, where each piece of state lives, and what is not finished.

The demo runs on **Stellar testnet**, with test money, throwaway keys and made-up demo numbers. [On the main network](#on-the-main-network) says what is different there. For what the product does and how to check it, start with the [README](../README.md). It also lists [what is real, simulated and planned](../README.md#what-is-real-simulated-and-planned).

## Contents

- [The parts](#the-parts)
- [What each part sees](#what-each-part-sees)
- [The flows, call by call](#the-flows-call-by-call)
- [Run it](#run-it)
- [Configuration](#configuration)
- [HTTP interfaces](#http-interfaces)
- [Identifiers, vouchers and signed requests](#identifiers-vouchers-and-signed-requests)
- [SDK](#sdk)
- [Contracts](#contracts)
- [Web app](#web-app)
- [Privacy rules the code follows](#privacy-rules-the-code-follows)
- [Known limits](#known-limits)
- [Hosting](#hosting)

## The parts

This is what `pnpm dev` runs on one machine, and what it talks to.

```mermaid
flowchart TB
  subgraph tab["Browser tab"]
    web["apps/web: the site and the app"]
  end

  subgraph local["Started by pnpm dev"]
    vite["Vite dev server, port 5173"]
    bridge["services/bridge, port 8791: wallet address service"]
    attester["services/attester, port 8792: number service"]
    pepper["services/pepper, port 8793: blind lookup service"]
  end

  subgraph testnet["Stellar testnet"]
    rpc["Soroban RPC"]
    horizon["Horizon"]
    friendbot["Friendbot"]
    directory["Directory contract"]
    pay["Pay contract"]
  end

  web -- "same-origin paths under /svc" --> vite
  vite --> bridge
  vite --> attester
  vite --> pepper
  bridge -- "asks for a record" --> attester
  attester -- "simulated reads" --> rpc
  web -- "register, revoke, simulated reads" --> rpc
  web -- "payments, incoming payments" --> horizon
  web -- "test money" --> friendbot
  rpc --> directory
  rpc --> pay
  pay -- "resolve, inside a payment" --> directory
```

| Path                                   | What it is                                                                                                | Where it runs                                      |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `apps/web`                             | The site and the app: Vite, React 19, React Router 8, Tailwind CSS 4, shadcn/ui, Motion                   | The browser                                        |
| `packages/core`                        | Phone numbers and the demo range, the blind evaluation on BLS12-381, identifier derivation, message types | The browser, the services, the scripts             |
| `packages/sdk`                         | Lookup, link and unlink, the directory client, payments, testnet helpers                                  | The browser, the services, the scripts             |
| `packages/cli`                         | `mergen resolve`: a lookup from a terminal                                                                | Node                                               |
| `services/attester`                    | The number service: demo numbers, vouchers, lookups by number                                             | A Cloudflare Worker, run locally by `wrangler dev` |
| `services/pepper`                      | The blind lookup service                                                                                  | A Cloudflare Worker, run locally by `wrangler dev` |
| `services/bridge`                      | The wallet address service: a SEP-0002 federation server                                                  | A Cloudflare Worker, run locally by `wrangler dev` |
| `services/hosted`                      | The same three services behind one request handler, for a deployment on one origin                        | One Node function (see [Hosting](#hosting))        |
| `contracts/directory`, `contracts/pay` | Two Soroban contracts (Rust, `soroban-sdk` 30.0.0)                                                        | Stellar testnet                                    |
| `scripts/`                             | The scripts below                                                                                         | Node                                               |

Each workspace has a README of its own with its interface and its tests.

| Script                        | Command                                  | What it does                                                                                                                                                                   | Sends transactions                                        |
| ----------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------- |
| `scripts/chain-setup.mjs`     | `pnpm chain:setup`, and every `pnpm dev` | First run: makes an attester key for this machine, registers the sample number in the directory contract and writes the two local settings files                               | On the first run, and to renew the sample                 |
| `scripts/chain-proof.mjs`     | `pnpm chain:proof`                       | Links a demo number, pays it through the pay contract, unlinks it, and shows that a payment signed before the unlink fails after it                                            | Yes, with throwaway keys                                  |
| `scripts/chain-verify.mjs`    | `pnpm chain:verify`                      | Builds both contracts from this checkout and compares their SHA-256 with the code on testnet. It needs Rust and the Stellar CLI; without them it compares the last local build | No. It only reads                                         |
| `scripts/chain-keepalive.mjs` | `pnpm chain:keepalive`                   | Calls `keepalive()` on both contracts, which extends how long testnet stores them. It needs no key of this project                                                             | Yes, from a throwaway account                             |
| `scripts/chain-deploy.mjs`    | `pnpm chain:deploy`                      | Deploys a directory and a pay contract of your own and rewrites `contracts/testnet.json`. Needed only when the contracts change                                                | Yes, with throwaway keys                                  |
| `scripts/mainnet/run.mjs`     | `pnpm mainnet`, `pnpm mainnet:rehearse`  | Puts both contracts and one made-up number on the main network, one step at a time, by hand. The rehearsal does the same on testnet                                            | Yes, on the main network only with a person at a terminal |
| `scripts/copy-flags.mjs`      | `node scripts/copy-flags.mjs`            | Copies the country flags of the number field from the `country-flag-icons` package into `apps/web/public/flags`. `--check` only compares                                       | No                                                        |

## What each part sees

The design keeps the phone number out of every place that does not need it. This table says what each part handles in the running code.

| Part                   | The phone number                                                                                                | The identifier | Keys it holds                                                          | Money                                                                           |
| ---------------------- | --------------------------------------------------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| The browser tab        | Yes, in memory only                                                                                             | Yes            | Two demo keys, in memory only. A person's own wallet keeps its own key | Signs for the demo wallets. A person's own wallet signs for itself              |
| Number service         | The demo numbers it hands out, and any number sent to `POST /v1/lookup`. It stores nothing about either         | Yes            | The attester key, which signs vouchers and nothing else                | None. It sends no transaction                                                   |
| Blind lookup service   | No. It receives a blinded curve point                                                                           | No             | The lookup key. In this prototype that is a published test key         | None                                                                            |
| Wallet address service | Yes, in every question it is asked. It keeps nothing and passes the number to the number service in a POST body | No             | None                                                                   | None                                                                            |
| Directory contract     | No                                                                                                              | Yes            | None                                                                   | None. It holds no balance                                                       |
| Pay contract           | No                                                                                                              | Yes            | None                                                                   | Moves XLM or USDC from the payer straight to the recipient. It holds no balance |

Soroban RPC, Horizon and Friendbot are public testnet services, not part of this project. They see transactions, addresses and identifiers, all of which are public, and no request of this project sends them a phone number.

Two honest notes on this table. The lookup key is published in `packages/core/src/test-key.ts`, so anyone can compute the identifier of any number: the identifier hides nothing in this prototype. And a note that a payer adds to a payment is part of the payment, so whatever the payer types there is public.

## The flows, call by call

The [README](../README.md#how-it-works) shows these as diagrams. Here they are as the calls the code makes.

### Link a number

1. The owner is a demo wallet or the person's own.
   - **A demo wallet:** `createGuestKeys` (`packages/sdk/src/testnet.ts`) makes two random keys in the tab. Friendbot funds the payer. In one transaction through Horizon, the payer creates the owner account with 5 XLM and buys some test dollars (USDC) on testnet's own market; when nobody is selling any, it goes without. If the browser cannot reach Friendbot, the request goes through `POST /v1/dev/fund` on the number service. The app starts this as soon as it is open and visible (`src/screens/shell/use-warm-up.ts`), because it is most of the first wait.
   - **The person's own wallet:** the app asks the wallet extension for access, checks that it is on the test network and can pay the fee, and gives it free test money when its account does not exist there yet (`fundAccount`).
2. `claimDemoNumber` sends `POST /v1/demo/voucher` with the owner's address.
3. The number service picks a demo number at random, derives its identifier, reads the directory contract to see that the number has no live record, and signs a voucher for one exact `register` call. It answers 201 with the number and the voucher.
4. The SDK checks the voucher before using it. The number must be in the demo range. Then the SDK builds the one `register` call the owner expects (this contract, this attester, this owner, the identifier of that number, the voucher's two times, no muxed id, no nested call) and requires the signed call to equal it byte for byte, signed by the attester for its own address.
5. `linkInDirectory` builds a call to `link` on the pay contract with the voucher attached. `link` calls `register` on the directory and then opens the owner's line for USDC, and the owner approves the whole call once. A demo key signs it in the tab; a wallet extension is asked, and has 4 minutes. Soroban RPC submits it, and the owner pays the fee. If any part fails, nothing is kept. (`registerInDirectory` sends `register` alone, without a line for dollars.)
6. The SDK reads the record back from the contract and returns it as Stellar holds it. If someone else took the number in between, it asks for another, up to 3 times.
7. If the connection drops after the transaction was sent, the SDK keeps asking for as long as a ledger could still take it. If it still cannot tell, it says so (`timeout`) and returns the number and the identifier. The app then says that it could not check, and the next try looks that number up before it asks for another one.

### Look a number up

1. `resolvePhone` normalises the input to E.164 (`+447700900100`).
2. It blinds the number: `B = r·H`, where `H` is the number hashed to a curve point and `r` is random. It sends `POST /v1/evaluate` with `B` to the blind lookup service, which answers `Z = k·B`.
3. It checks `Z` against the lookup service's public key, which is compiled into `@mergen/core`, removes `r`, and derives the identifier. An answer that fails the check ends the lookup as `unavailable`. The blind path never falls back to sending the number.
4. `readDirectory` simulates `resolve(identifier, [attester], 0)` on the directory contract through Soroban RPC. A simulated call needs no key and no fee, and writes nothing.
5. The result is `found` with the owner's address, or `none`, `expired` or `conflict`. A record whose owner asked not to be found, or that names one customer inside a shared account (`muxed_id`), reads as `none`: a plain payment to the address would not do what the record says.

The app does this 250 ms after the last key press, and only for a number that passes the field's checks.

### Pay

Every payment in the app is a call to `pay` on the pay contract, in USDC or XLM. `src/state/effects/rails.ts` builds and submits it, and `src/state/effects/pay.ts` decides who pays and how they approve.

1. `prepareCheckedPayment` builds the call: the identifier, the attester, the asset, the amount, the recipient the person confirmed, whether the confirm step warned that the number is new, and the note. Soroban RPC simulates it, so a refusal shows up here, before anybody signs.
2. The payer approves it. The demo payer's key signs in the tab. For a person's own wallet, `checkPayerFunds` first reads whether it has the money, and then the wallet extension is asked; `acceptWalletSignature` accepts the answer only when it is the same transaction, for the test network, signed by the connected account.
3. `submitSigned` sends it and follows it until the network has decided.
4. When the transaction runs, the contract resolves the record again, requires that the recipient is still the owner, asks for an explicit yes when the owner changed less than 7 days ago, and only then moves the money. So a payment signed before an unlink fails after it, however long the approval took.

A refusal becomes one plain sentence. When the number is not linked any more, or was linked again, the app looks it up once more and shows what it is now. When the recipient cannot receive dollars, or our test wallet has none, the app offers the same payment in XLM. Nothing is sent without a new hold.

A payment is never retried without a new action from the person. When the answer to a submitted payment never arrives, the app says that it could not confirm the payment, and does not say "Nothing was sent".

**Without the pay contract**, which is the case with the local stand-in store, the app sends a plain XLM payment through Horizon (`buildPayment`, `submitPayment`) with the note as a text memo. It looks the number up again right before that.

### Money that arrives

`watchPayments` listens to Horizon's stream for the owner's account, and `recentIncomingPayments` asks every 4 seconds beside it. Both report XLM and USDC, whether the money was sent plainly or through a contract. The note of a checked payment is read from the call itself, and the note of a plain one from its memo.

### Unlink

1. `revokeDemoNumber` builds `revoke(owner, attester, identifier)`, the owner signs it, and Soroban RPC submits it. No service takes part.
2. The contract deletes the record. Once that transaction is in a ledger, `resolve` answers `NotFound`. If the answer was lost on the way, the app reads the directory before it says anything about the unlink.
3. The app then asks two readers whether they still find the number: the number service (`POST /v1/lookup`) and the wallet address service (`POST /address`). Both send the number in a POST body.

### A wallet that knows nothing about Mergen

1. The wallet reads `/.well-known/stellar.toml` on the domain after the `*` and finds `FEDERATION_SERVER`.
2. It sends `GET /address?q=+447700900100*<domain>&type=name`, as SEP-0002 defines.
3. The wallet address service passes the number to the number service in a POST body. The number service derives the identifier and reads the contract.
4. The wallet gets `account_id`, or a 404 that is the same for every kind of miss.
5. The wallet sends a plain payment to that address. Stellar does not check the link inside it, so a wallet that looked the address up before an unlink can still pay it.

## Run it

```sh
pnpm install
pnpm dev
```

`pnpm dev` builds `@mergen/core` and `@mergen/sdk`, runs `scripts/chain-setup.mjs`, and then starts four processes.

| Process                                              | Port | Started by                               |
| ---------------------------------------------------- | ---- | ---------------------------------------- |
| Web app (Vite)                                       | 5173 | `apps/web` `dev`                         |
| `services/bridge`: wallet address service (SEP-0002) | 8791 | `services/bridge` `dev` (`wrangler dev`) |
| `services/attester`: number service                  | 8792 | `services/attester` `dev`                |
| `services/pepper`: blind lookup service              | 8793 | `services/pepper` `dev`                  |

Port 8787 is not used.

- **The browser calls same-origin paths.** The Vite dev server passes `/svc/wallets`, `/svc/attester` and `/svc/pepper` on to the three services (`apps/web/vite.config.ts`). Its proxy answers 502 without writing a log line when a service is down, because a request path can carry a phone number.
- **The services find each other locally.** The wallet address service reaches the number service through a service binding (`ATTESTER`) in Wrangler's local dev registry, with `ATTESTER_ORIGIN` as the HTTP fallback.
- **What the setup does.** On the first run it makes an attester key for this machine and a sample payee key, asks Friendbot for test money for both, registers the sample number +44 7700 900 100 under this machine's attester for 90 days, and writes `services/attester/.dev.vars` and `apps/web/.env.local`. On later runs it only checks that the sample record is still there, and registers a new one when it has ended.
- **When testnet cannot be reached.** On the first run nothing is written, the script prints `Links stay in the local stand-in store: …`, and links are kept by a local store instead of the contract. There is no such fallback after a machine is set up: the script prints `Stellar testnet did not answer. The app starts, but links and lookups answer "unavailable" until it does.`

## Configuration

Nothing has to be set by hand to run the project. `pnpm dev` writes the two local files it needs, and git ignores both.

### Web app (`apps/web`, read at build time in `src/lib/config.ts`)

| Name                         | Default                                                                 | Purpose                                                                                                 |
| ---------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `VITE_ATTESTER_URL`          | `/svc/attester`                                                         | The number service                                                                                      |
| `VITE_PEPPER_URL`            | `/svc/pepper`                                                           | The blind lookup service. An empty value turns the blind path off                                       |
| `VITE_BRIDGE_URL`            | `/svc/wallets`                                                          | The wallet address service                                                                              |
| `VITE_DIRECTORY_CONTRACT_ID` | written to `.env.local` by `pnpm dev`                                   | The directory contract. Without this and the next one, the app uses the local stand-in store            |
| `VITE_DIRECTORY_ATTESTER`    | written to `.env.local` by `pnpm dev`                                   | The attester whose records the app reads                                                                |
| `VITE_RPC_URL`               | `https://soroban-testnet.stellar.org`                                   | Soroban RPC                                                                                             |
| `VITE_HORIZON_URL`           | `https://horizon-testnet.stellar.org`                                   | Horizon                                                                                                 |
| `VITE_FRIENDBOT_URL`         | `https://friendbot.stellar.org`                                         | Friendbot                                                                                               |
| `VITE_EXPLORER_URL`          | `https://stellar.expert/explorer/testnet`                               | The explorer behind "View on Stellar"                                                                   |
| `VITE_FEDERATION_DOMAIN`     | `sandbox.localhost` on a local host, otherwise the page's own domain    | The domain in the wallet address the app asks about after an unlink                                     |
| `VITE_SOURCE_URL`            | empty                                                                   | Reserved for a link to the source repository. No page shows it yet                                      |
| `VITE_SITE_URL`              | `https://mergen-pi.vercel.app` (`DEFAULT_SITE_URL` in `src/lib/seo.ts`) | The site's public address, for canonical links, the sitemap and link previews. Read in `vite.config.ts` |

### Number service (`services/attester`)

| Name                    | Where it is set                    | Default                               | Purpose                                                                      |
| ----------------------- | ---------------------------------- | ------------------------------------- | ---------------------------------------------------------------------------- |
| `ATTESTER_SECRET`       | `.dev.vars`, written by `pnpm dev` | empty                                 | The attester's secret key, which signs vouchers. The only secret of the demo |
| `DIRECTORY_CONTRACT_ID` | `.dev.vars`, written by `pnpm dev` | empty                                 | The directory contract                                                       |
| `RPC_URL`               | `wrangler.jsonc`                   | `https://soroban-testnet.stellar.org` | Soroban RPC                                                                  |
| `DEMO_TTL_HOURS`        | `wrangler.jsonc`                   | `24`                                  | How long a demo link lasts                                                   |
| `FRIENDBOT_URL`         | `wrangler.jsonc`                   | `https://friendbot.stellar.org`       | Where `/v1/dev/fund` sends its request                                       |
| `IDENTIFIER_MODE`       | `wrangler.jsonc`                   | `bls-test-key`                        | How identifiers are derived. `hmac-dev` is a labelled fallback               |
| `AUTH_V2`               | `wrangler.jsonc`                   | `true`                                | Signs vouchers in the address-bound form. `false` selects the older form     |
| `SEED_OWNER`, `SEED_AT` | `.dev.vars`, written by `pnpm dev` | empty                                 | The sample payee of the stand-in store, and when its 90 days began           |

With both `ATTESTER_SECRET` and `DIRECTORY_CONTRACT_ID` set, records are on Stellar. With either one missing, the service uses its local stand-in store.

A host of its own takes a few more: `MERGEN_NETWORK`, `ATTESTER_ADDRESS` (the public address, for a host that only answers lookups), `LOOKUP_SECRET` with `LOOKUP_KEY_VERSION` (a lookup key of its own) and `RPC_URL_FALLBACK`. They are in [services/hosted/README.md](../services/hosted/README.md); the local services need none of them.

### The other two services

| Name                | Service                | Default                 | Purpose                                                               |
| ------------------- | ---------------------- | ----------------------- | --------------------------------------------------------------------- |
| `IDENTIFIER_MODE`   | Blind lookup service   | `bls-test-key`          | `hmac-dev` turns the blind evaluation off: `/v1/key` then answers 503 |
| `FEDERATION_DOMAIN` | Wallet address service | `sandbox.localhost`     | The domain after the `*` in the addresses it answers for              |
| `PUBLIC_ORIGIN`     | Wallet address service | `http://localhost:8791` | Its own origin, written into `stellar.toml`                           |
| `ATTESTER_ORIGIN`   | Wallet address service | `http://localhost:8792` | The number service, used when the service binding is missing          |

The settings of a hosted deployment are in [Hosting](#hosting).

### The one secret of the demo

The attester key is the only secret of the demo. It is a throwaway testnet key that signs vouchers and nothing else. On a developer's machine it lives in `services/attester/.dev.vars`; on a hosted deployment it lives in the host's secret settings. It is never printed, committed or put on a command line.

The lookup key of the demo is not a secret: it is a published test key in `packages/core/src/test-key.ts`, and the code says so. A deployment on the main network has a secret one of its own: see [On the main network](#on-the-main-network).

## HTTP interfaces

Every service sends `Access-Control-Allow-Origin: *` and `Cache-Control: no-store` on every answer, errors included, and answers `OPTIONS` with 204. No service writes a request URL, a body, a phone number or an identifier to a log. Error bodies are `{ "error": "<code>" }`, except where SEP-0002 says otherwise.

### Number service (`services/attester`, port 8792)

| Method and path               | Request                          | Answer                                         | Errors                                                                             |
| ----------------------------- | -------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------- |
| `GET /health`                 |                                  | 200, see below                                 |                                                                                    |
| `POST /v1/demo/voucher`       | `{ "owner": "G…" }`              | 201 `{ number, voucher }`                      | 400 `invalid_request`, 409 `pool_exhausted`, 429 `rate_limited`, 503 `unavailable` |
| `POST /v1/lookup`             | `{ "number": "+44…" }`           | 200 `LookupResponse`                           | 400 `invalid_number`, 429 `rate_limited`, 503 `unavailable`                        |
| `GET /v1/records/:identifier` | 64 hex characters                | 200 `LookupResponse`                           | 400 `invalid_identifier`, 429 `rate_limited`, 503 `unavailable`                    |
| `POST /v1/dev/fund`           | `{ "address": "G…" }`            | 200 `{ funded: true, hash }`                   | 400 `invalid_request`, 429 `rate_limited`, 502 `friendbot_failed`                  |
| `POST /v1/demo/claim`         | `{ owner, ts, sig }`             | 201 `{ number, record }`                       | 400, 401 `bad_signature`, 409 `pool_exhausted`, 429 `rate_limited`                 |
| `POST /v1/demo/revoke`        | `{ identifier, owner, ts, sig }` | 200 `{ revoked: true, identifier, revokedAt }` | 400, 401 `bad_signature`, 403 `not_owner`, 404 `not_found`                         |

`GET /health` says where records are kept:

```json
{
  "ok": true,
  "service": "attester",
  "network": "testnet",
  "keyVersion": 0,
  "store": "stellar",
  "contractId": "C…",
  "attester": "G…"
}
```

With the stand-in store there is `"store": "stand-in"` and no contract or attester. No key is ever part of an answer.

- **With records on Stellar** (the mode `pnpm dev` sets up), linking is `POST /v1/demo/voucher` followed by the owner's own `register` transaction, and unlinking is the owner's own `revoke` transaction. `POST /v1/demo/claim` and `POST /v1/demo/revoke` answer 404.
- **With the stand-in store**, linking and unlinking are the two signed requests `POST /v1/demo/claim` and `POST /v1/demo/revoke`, and `POST /v1/demo/voucher` answers 404.
- A lookup by number means that this service sees the number. It derives the identifier, reads the record and stores nothing.
- `POST /v1/dev/fund` passes a request on to Friendbot. The app uses it only when the browser cannot reach Friendbot itself.
- Limits are counted in memory. Per client address (one IPv6 /64 is one client): 30 vouchers or claims an hour, 120 lookups a minute, 10 funding requests an hour. Vouchers also have a limit of 10 an hour per owner and 240 an hour in all. A 429 carries `retryAfter` in seconds.

```ts
type RecordView = {
  identifier: string; // 64 lowercase hex characters
  owner: string; // the G address that receives payments
  source: "demo"; // the only source in this prototype
  claimedAt: string; // ISO time of the latest register
  ownerSince: string; // ISO time since this owner has held the record
  expiresAt: string; // ISO time the record stops resolving
  store: "stand-in" | "stellar"; // "stellar": read from the directory contract
  identifierMode: "bls-test-key" | "hmac-dev";
};

type LookupResponse =
  | { status: "found"; record: RecordView }
  | { status: "none" }
  | { status: "expired"; expiredAt: string }
  | { status: "conflict" } // only the contract can answer this
  | { status: "rate_limited"; retryAfter: number };
```

A record view never includes the number. The voucher's fields and lifetime are in [services/attester/README.md](../services/attester/README.md#a-voucher).

**The stand-in store** is a SQLite-backed Durable Object (`src/record-store.ts`), one instance, keyed by identifier. It never holds a phone number. A record that has ended keeps answering `expired` until the number is claimed again, and a claim replaces it. Nothing in it is on Stellar.

### Blind lookup service (`services/pepper`, port 8793)

| Method and path     | Request                                                        | Answer                                                                              | Errors                                                                                                            |
| ------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `GET /health`       |                                                                | `{ ok: true, service: "pepper", keyVersion: 0, publicKey: "<hex>", testKey: true }` |                                                                                                                   |
| `GET /v1/key`       |                                                                | `{ keyVersion: 0, publicKey: "<hex, G2 compressed, 96 bytes>", testKey: true }`     |                                                                                                                   |
| `POST /v1/evaluate` | `{ keyVersion: 0, blinded: "<hex, G1 compressed, 48 bytes>" }` | `{ evaluated: "<hex, 48 bytes>" }`                                                  | 400 `bad_point` (off the curve, outside the subgroup, or the identity), 400 `bad_key_version`, 429 `rate_limited` |

The limit is 120 evaluations a minute per client address, counted in memory.

### Wallet address service (`services/bridge`, port 8791)

| Method and path                                                      | Answer                                                                                                        |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `GET /.well-known/stellar.toml`                                      | 200, `text/plain`: `FEDERATION_SERVER="<PUBLIC_ORIGIN>/address"` and the passphrase of the host's network     |
| `GET /address?q=+<number>*<domain>&type=name`                        | 200 `{ stellar_address, account_id, memo_type: "text", memo: "TESTNET" }`. On the main network without a memo |
| `POST /address` with `{ "q": "+<number>*<domain>", "type": "name" }` | The same answer as the GET                                                                                    |
| `GET /health`                                                        | 200 `{ "ok": true, "service": "bridge" }`                                                                     |
| Any miss                                                             | 404 `{"detail":"not found"}`                                                                                  |
| The number service cannot be reached                                 | 503 `{"detail":"unavailable"}`                                                                                |

Wallets use the GET, which puts the number in the query string. The POST is for a caller that must keep the number out of a URL; the app uses it after an unlink.

Serving rules, each pinned by a test:

- There is never a redirect: `/address/` is a 404.
- The name must be `+` followed by 8 to 15 digits. The domain must equal `FEDERATION_DOMAIN`, in any letter case.
- In a query string a leading space in `q` is read as `+`, because a literal `+` arrives as a space.
- Every miss gets the same 404, byte for byte: an unknown, unlinked or expired number, a short name, another domain, `type=id` or any other type, a missing `q`, an unknown path, any other method.
- Only a record owned by a `G…` address is served.
- A POST reads its body only, at most 1024 bytes, and ignores any query string.
- The number service must answer within 2.5 seconds (6 on the main network, where it may have to ask a second server), or the answer is the 503.

Example, with `pnpm dev` running:

```sh
curl -s 'http://localhost:8791/address?q=%2B447700900100*sandbox.localhost&type=name'
```

## Identifiers, vouchers and signed requests

### How an identifier is derived

The code is in `packages/core` (`blind.ts`, `identifier.ts`), on BLS12-381 with `@noble/curves`.

1. The input is an E.164 number that matches `^\+[1-9][0-9]{6,14}$`.
2. `H = hash_to_G1("tel:" + number)`, with the suite `BLS12381G1_XMD:SHA-256_SSWU_RO_` and the domain separation tag `"MERGEN-V01-CS01-with-" + suite`.
3. The client picks a random `r` and sends `B = r·H`. The service checks `B` and returns `Z = k·B`. The client checks `Z`, requires `e(Z, g2) = e(B, PK)`, and computes `S = r⁻¹·Z`, which equals `k·H`.
4. `pepper = HKDF-SHA-256(S, salt = empty, info = "mergen/v1/pepper" ‖ u32be(keyVersion))`, 32 bytes.
5. `identifier = SHA-256("mergen/v1/id" ‖ u32be(keyVersion) ‖ pepper)`, written as 64 hex characters.

The number service computes the same identifier directly as `S = k·H`, because it already sees the numbers it handles. The sample number +44 7700 900 100 has the identifier `c50d6d5b11641d167c57a3626292628f5e37207e435ed033a44b56bc394aac2e` under the published test key.

### A voucher

A voucher is a Soroban authorization entry that the attester signs for one exact `register` call: this contract, this identifier, this owner, this expiry and this issue time. `signRegisterVoucher` in `packages/sdk/src/directory.ts` makes it, and `openVoucher` checks it on the owner's side, for `register` and for `link` alike.

It can be used for about 5 minutes: the entry is valid for 60 ledgers, and the contract rejects an issue time older than 5 minutes. A voucher is of no use to anyone who cannot also sign as the owner, because `register` requires both signatures.

### Signed requests of the stand-in store

Only the stand-in store uses these. The owner signs a short text with its ed25519 key, and the service accepts it when `ts` is within 120 seconds of its clock.

- `claimMessage(owner, ts)` is `"mergen-proto/v1/claim\n" + owner + "\n" + ts`.
- `revokeMessage(identifier, owner, ts)` is `"mergen-proto/v1/revoke\n" + identifier + "\n" + owner + "\n" + ts`.

### Phone numbers

`libphonenumber-js` reports the fiction range as possible but not valid. So `toE164` in `@mergen/core` accepts any possible number, and the app's number field accepts a number that is possible and either in the demo range or valid for its country.

## SDK

`@mergen/sdk` is what the app, the services and the scripts share. Its functions and types are listed in [packages/sdk/README.md](../packages/sdk/README.md).

| Area                   | Functions                                                                                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Lookup                 | `resolvePhone`, `toFederationAddress`                                                                                                                  |
| Link and unlink        | `claimDemoNumber`, `revokeDemoNumber`                                                                                                                  |
| The directory contract | `readDirectory`, `signRegisterVoucher`, `buildRegisterOperation`, `registerInDirectory`, `revokeInDirectory`, `submitSigned`                           |
| The pay contract       | `prepareCheckedPayment`, `linkInDirectory`, `buildLinkOperation`, `noteFits`                                                                           |
| Payments               | `buildPayment`, `keySigner`, `submitPayment`, `acceptWalletSignature`, `checkPayerFunds`, `watchPayments`, `recentIncomingPayments`, `readPaymentMemo` |
| Testnet helpers        | `TESTNET`, `createGuestKeys`, `fundAccount`, `isAccountId`, `explorerUrl`                                                                              |

```ts
type ResolveResult =
  | {
      status: "found";
      path: "blind" | "server";
      e164: string;
      record: RecordView;
      destination: string;
    }
  | { status: "none" | "conflict" | "invalid"; path: "blind" | "server" }
  | { status: "expired"; path: "blind" | "server"; expiredAt: string }
  | { status: "rate_limited"; retryAfter: number }
  | { status: "unavailable" };
```

`resolvePhone` takes the **blind path** when `pepperUrl` is set and the **server path** otherwise. On the blind path with `directory` set, it reads the record from the contract itself; without `directory` it asks the number service by identifier. It never throws for a network or service error.

The command line tool in `packages/cli` wraps `resolvePhone`: `mergen resolve <number> [--attester <url>] [--pepper <url>] [--json]`. It never prints the number. Its exit codes are 0 for found, 1 for none, expired or conflict, 2 for invalid input, and 3 for rate limited or unavailable.

## Contracts

Both contracts are deployed on Stellar testnet. They are not audited. Their functions, rules, error codes and events are in [contracts/README.md](../contracts/README.md).

| Contract  | Address                                                    | What it does                                                                                                                                                              |
| --------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Directory | `CCGRXVOIROKMTYUKYB36DX4LJCLNAZWRT7PAONT3PS2DLUBM5QVK6UAT` | Stores one record per identifier and attester. `register` needs the attester and the owner; `revoke` needs the owner or the attester                                      |
| Pay       | `CC4ZT63HEH2WRK4R4W5OEB3DVGDKUQZTTABGFNSUXAOMLJKABHODLBZE` | Pays the owner of a record in XLM or USDC, after resolving the record again inside the same transaction. Links a number and opens the owner's dollar line in one approval |

- The addresses are in [contracts/testnet.json](../contracts/testnet.json), which `pnpm chain:deploy` wrote on 2026-12-14. The first version of both contracts, from 2026-12-11, is no longer used.
- The directory was created without an admin, so its code cannot be replaced. The pay contract has no admin either.
- When the attester, and not the owner, deletes a live record, the number stays reserved for its owner for as long as the owner had held it, at most 7 days. A stolen attester key cannot hand a linked number to somebody else at once.
- Records are stored per attester, and the contract keeps no list of attesters. A reader names the attesters it trusts in `resolve`. Every clone of this repository registers under an attester of its own, in the same public contract.
- Neither contract sees a phone number or holds money. The directory has no function that lists records or finds a number from an address.
- `pnpm chain:verify` builds both contracts from this checkout and compares their SHA-256 with the code on testnet.
- Testnet stores a contract only for a limited time. `pnpm chain:keepalive` calls `keepalive()` on both contracts to extend it. See [Storage lifetime](../contracts/README.md#storage-lifetime).

## On the main network

`scripts/mainnet` puts the same two contracts on Stellar's main network, with one made-up number linked. The code is the same bytes as on testnet. What is different:

|                       | Testnet (the demo)                                          | Main network                                                                                                            |
| --------------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Who can link a number | Anyone, a demo number from the number service               | Only the maintainers, by hand, with `scripts/mainnet`                                                                   |
| The vouching key      | On the host, in its secret settings                         | On a maintainer's machine, never on a server                                                                            |
| The lookup key        | The published test key, version 0                           | A secret one made for this deployment, version 1. The host keeps it, and its public part is in `contracts/mainnet.json` |
| The host              | The site, the app and the services, at mergen-pi.vercel.app | The lookups only, at mergenpay.vercel.app: no app, no faucet, no vouchers                                               |
| The standard address  | Answers with the memo "TESTNET"                             | Answers without a memo                                                                                                  |
| RPC                   | SDF's public testnet server                                 | Two public servers of other companies, one after the other                                                              |

The host runs the same code as the demo's (`services/hosted`) with `MERGEN_NETWORK=mainnet`. In that mode it needs every setting named for it, never falls back to the test key or to testnet, and answers 503 when one is missing.

## Web app

`apps/web` is one Vite single-page app: a small public site and the product. The site and the app speak to an ordinary person in plain words. Every technical term in this document stays out of the interface (see [design/BRAND.md](../design/BRAND.md#site)).

### Routes

React Router 8, with `createBrowserRouter` in `src/router.tsx`.

| Path            | Layout | Module                             | Page                                                                    |
| --------------- | ------ | ---------------------------------- | ----------------------------------------------------------------------- |
| `/`             | site   | `src/routes/landing/page.tsx`      | Landing: the promise, a hands-on illustration, the story in three steps |
| `/how-it-works` | site   | `src/routes/how-it-works/page.tsx` | Illustrated steps and questions in plain words                          |
| `/privacy`      | site   | `src/routes/privacy/page.tsx`      | What Mergen keeps and never keeps                                       |
| `/app`          | app    | `src/routes/app/my-number.tsx`     | "My number": get a demo number, get paid, unlink                        |
| `/app/pay`      | app    | `src/routes/app/pay.tsx`           | "Pay": number, amount, note, which wallet pays, review, hold to send    |
| `/app/activity` | app    | `src/routes/app/activity.tsx`      | "Activity": what happened in this visit                                 |
| `*`             | site   | `src/routes/not-found/page.tsx`    | Not found                                                               |

No route carries a phone number in a path, a parameter or a query string. The site pages have fixed titles, and the app's title is always "Mergen".

### Page heads and search

The app is one script that draws every page, and link previews and many crawlers never run scripts. So the build writes one HTML file per page, and the files differ only in `<head>`.

- **One table.** `src/lib/seo.ts` lists the pages (`PAGES`): the path, the file, whether search engines may list it, and the route modules that draw it. The words are in `src/content/seo.ts`, which the word test reads with the rest of the copy.
- **The build.** `vite.seo.ts` is a Vite plugin. It writes `index.html`, `how-it-works.html`, `privacy.html`, `app.html`, `app/pay.html`, `app/activity.html` and `404.html`. Each carries its page's title, description, robots rule and Open Graph and Twitter card tags. The three public pages also carry a canonical link and a small block of structured data (`WebSite` on the landing page, `BreadcrumbList` on the other two), with no ratings, counts or prices. The plugin writes `robots.txt` and `sitemap.xml` from the same table.
- **What search may list.** `/`, `/how-it-works` and `/privacy`. The three app paths and the not-found page say `noindex`. `robots.txt` lets crawlers read every page, so that they can see that tag; it keeps them away from `/svc/` and `/address`.
- **Moves inside the app.** The root route calls `applyHead()` after every navigation, so the title, the description, the canonical link and the robots rule follow the page when no new HTML is loaded. Pages set none of this themselves; only an error screen names the tab.
- **The site's address.** Canonical links, the sitemap and the preview tags need the public address. It comes from one place: `VITE_SITE_URL` at build time, or `DEFAULT_SITE_URL` in `src/lib/seo.ts`. A value that is not a web address fails the build.
- **The dev server** fills the same tags in for the path it is asked for, and answers `/robots.txt` and `/sitemap.xml`.

### Layouts

- **Root** (in `src/router.tsx`): `ScrollRestoration`, and React's `<ViewTransition>` keyed by layout, so moving between the site and the app crossfades the whole page. Error boundaries at the root, the site and the app keep the surrounding layout when a page fails.
- **Site layout** (`src/layouts/site-layout.tsx`): the header, the content and the footer. The header button steps back to an outline while a page's own primary button is on screen, so a screen never shows two filled buttons.
- **App layout** (`src/layouts/app-layout.tsx`): the header with the look switch and the ⋯ menu (How it works, Privacy, About this demo, Start over), the three tabs, the payment tray, the guide pill and the command menu (⌘K or Ctrl K). It holds the state provider, so state survives a change of tab.
- On first load the route decides which tab is open, so `/app/pay` can be opened directly and reloaded. After that the tab and the route follow each other, and the tab cannot change while a payment is being sent.

### Code splitting

Every route is lazy, so each page is its own chunk. The site pages carry neither `@stellar/stellar-sdk` nor the app state: those load with `/app`. The code that talks to wallet extensions (`src/state/wallet-kit.ts`) is loaded only when a person opens the wallet list. The figure in the landing hero is built from the product's components and makes no network calls.

Four things keep the first load short. Each page's HTML file hints at that page's chunks (`modulepreload`, low priority, last in `<head>`), so the browser fetches them together with the first script instead of one round trip later, and still fetches the stylesheet and the first script ahead of them. `@mergen/core` is built as one file per source file and marked free of side effects, so a page that only needs a phone helper does not take the curve arithmetic of the blind lookup along. `apps/web/package.json` names its only files with side effects, so a page that uses one component of the `components/mergen` index does not take the others (the country picker, the command menu) along. The toaster, which only shows money arriving in the app, is fetched after the first paint.

### State

All state is in memory. The reducer (`src/state/machine.ts`) is pure and unit-tested; the flows that talk to the network are in `src/state/effects`, one small file each (`guest`, `lookup`, `wallets`, `link`, `pay` with `rails`, and `incoming`), put together in `src/state/effects.ts`; `src/state/store.tsx` joins the two sides.

- **Keys** sit in a module-level vault (`src/state/key-vault.ts`), outside React state. Only public keys leave it.
- **A connected wallet** is its name and address in memory. The address is used to build transactions and is never shown or stored.
- **What payments can do** follows from the settings (`payTerms` in `src/state/money.ts`): with the pay contract, dollars and XLM and a note of 64 bytes; without it, XLM and a note of 28 bytes.
- **Nothing personal is stored.** The phone number, the keys and the activity list never enter a URL, a page title, `localStorage`, `sessionStorage`, IndexedDB or a cookie. Reloading starts a clean session on the same tab.
- **Two things are stored**, neither of them personal: the router's scroll positions (`sessionStorage`, under `mergen-scroll`) and, only after a visitor picks a look, that choice (`theme` in `localStorage`).

The life of a link, as the `Mine` state:

```mermaid
stateDiagram-v2
  [*] --> take
  take --> claiming: Get a demo number, or Use my own wallet
  claiming --> claimed: the link is saved
  claiming --> claiming: a step failed, then Try again
  claiming --> take: Back, after an own wallet did not approve
  claimed --> revoking: Slide to unlink
  revoking --> revoked: the unlink is saved
  revoking --> claimed: the unlink failed
  claimed --> take: Start over
  revoked --> take: Start over
```

The life of a payment, as the `Tray` state:

```mermaid
stateDiagram-v2
  [*] --> closed
  closed --> confirm: Review, and the number is linked
  closed --> outcome: Review, and the number cannot be paid
  confirm --> sending: Hold to send
  sending --> receipt: the payment went through
  sending --> failed: refused, stopped or no answer
  failed --> sending: Try again
  failed --> confirm: Pay from our test wallet, or Send XLM instead
  confirm --> closed: Cancel
  receipt --> closed: Done
  failed --> closed: Close
  outcome --> closed: Done
```

```ts
type Tab = "mine" | "pay" | "activity";

type Mine =
  | { kind: "take" }
  | {
      kind: "claiming";
      wallet: ConnectedWallet | null; // the person's own, or null for the demo wallet
      stage: "money" | "approve" | "writing"; // where that wallet is
      writing: StepState;
      error: ClaimError | null;
    }
  | { kind: "claimed"; claim: Claim; revokeError: RevokeFailure | null }
  | { kind: "revoking"; claim: Claim; stage: "money" | "approve" | "writing" }
  | { kind: "revoked"; claim: Claim; revokedAt: string; readers: Reader[] };

type Lookup =
  | { status: "incomplete" }
  | { status: "looking"; e164: string; seq: number }
  | { status: "done"; e164: string; seq: number; result: LookupResult; retryUntil: number | null };

// Payment: recipient, amount, currency, note, whether the number is new, and the wallet that pays.
type Tray =
  | { kind: "closed" }
  | ({ kind: "confirm" } & Payment)
  | ({ kind: "sending"; stage: "wallet" | "approve" | "signing" } & Payment)
  | ({ kind: "receipt"; hash: string; href: string } & Payment)
  | ({
      kind: "failed";
      code: string;
      reason: SendFailure;
      unknown: boolean;
      href: string | null;
    } & Payment)
  | {
      kind: "outcome";
      outcome: "none" | "expired" | "conflict" | "rate_limited" | "unavailable" | "moved";
      e164: string;
      expiredAt: string | null;
      retryUntil: number | null;
      afterRevoke: boolean;
      nothingSent: true;
    };

interface State {
  terms: PayTerms; // the currencies and the note length of this build
  tab: Tab;
  guest: Guest; // the two demo wallets: public keys, funding progress and whether they have dollars
  mine: Mine;
  pay: Pay; // country, digits, amount, currency, note, lookup and tray
  wallets: Wallets; // which wallet pays, and the search for wallet extensions
  trail: Trail; // the four steps of the guide
  incoming: Incoming; // payments that arrived at the linked wallet
  activity: ActivityItem[]; // newest first, at most 50
  nextId: number;
}
```

A failed payment with `unknown: true` is one whose answer never arrived. The app then says that it could not confirm the payment, lists it under Activity, and does not say "Nothing was sent".

### The app, in plain words

| Moment               | What the person sees                                                                                                                                                 | Primary button                |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| My number: before    | An empty number card, "Use my own wallet", and "Demo numbers are made up and last 24 hours."                                                                         | "Get a demo number"           |
| My number: linking   | One changing line: "Creating your demo wallet…", "Adding test money…", "Linking your number…", and for an own wallet "Approve it in Rabet…" with "Cancel"            | none                          |
| My number: linked    | The number card, the arc to "Your demo wallet" or the name of the person's own, "Received" with a total in dollars and in XLM, when the link ends, "Slide to unlink" | "Pay it from our test wallet" |
| My number: unlinked  | The card greyed out, "Unlinked. This number no longer leads to your wallet." and "Checked just now"                                                                  | "Try paying it again"         |
| Pay                  | The country picker and number field, the keypad, the amount in dollars or XLM, a note, which wallet pays, and "Linked to a wallet"                                   | "Review"                      |
| Tray: confirm        | "Send $1 to +44 7700 900 215", and an amber line when the number was linked under 7 days ago                                                                         | "Hold to send"                |
| Tray: sent           | "Sent", the amount and the number, and "View on Stellar"                                                                                                             | "Done"                        |
| Tray: other outcomes | One plain sentence, "Nothing was sent." where that is true, and one next step                                                                                        | one per outcome               |
| Activity             | Money sent and received, numbers linked and unlinked. Each row opens its page with "View on Stellar"                                                                 | none                          |

The interface shows no address, hash, QR code or code. The one place the app says what is not real is "About this demo" in the ⋯ menu. Its wording follows the build (`src/lib/link-store.ts`): "saved on the Stellar test network" when the directory contract is configured, and "kept by the Mergen demo service on this computer" when the stand-in store is in use.

"Checked just now" after an unlink comes from the two lookups described in [Unlink](#unlink). The interface does not name the services behind them.

### Design system

The theme is the set of shadcn CSS variables in `apps/web/src/index.css` (`:root` and `.dark`). There are two looks, paper and graphite. A first visit opens with paper whatever the device setting; the switch in every header changes the look, and the command menu also offers "Match my device". Clay means a phone number, pine means a wallet, and amber is for caution only. The type is Schibsted Grotesk Variable, with IBM Plex Mono for phone numbers and amounts. Motion comes from `motion/react` with the presets in `src/lib/motion.ts`, inside `MotionConfig reducedMotion="user"`.

The values, the type scale, the grid, the motion rules and the list of things this design never does are in [design/BRAND.md](../design/BRAND.md). No image is needed for a page to look complete: each image slot has a figure drawn in code behind it. The prompts for the generated images are in [design/ASSET-PROMPTS.md](../design/ASSET-PROMPTS.md).

### Language

English only, with no language switch. All of the app's words are in `src/i18n/locales/en.ts` and the site's are in `src/content/`. A unit test (`src/i18n/copy.test.ts`) reads both against the list of words the interface never uses, and the end-to-end test carries the same list.

## Privacy rules the code follows

- The phone number is never in a URL of the site or the app, a page title, browser storage or a cookie.
- A lookup in the app sends a blinded point and then reads the contract by identifier. The number does not leave the tab.
- The number is sent to a service in two cases. The number service names the demo number it hands out. And the check after an unlink sends the number in two POST bodies, to the number service and to the wallet address service.
- An outside wallet's lookup is the one request that carries a number in a URL, because SEP-0002 defines it as a GET with the number in the query string. The app never makes that request.
- No service of this project writes a URL, a body, a number or an identifier to a log. Request logging is off in each service's `wrangler.jsonc`. What a hosting platform logs by itself is a separate matter: see [Known limits](#known-limits).
- Keys made in the browser stay in memory, are never logged, and are gone when the tab closes.
- A wallet extension only signs. The app builds the transaction, a link, an unlink or a payment, and accepts only a signature by the connected account over that exact transaction, for the test network.
- Demo numbers are made up. No real person's number appears anywhere in the repository.

## Known limits

- **The lookup key is published.** Anyone can compute the identifier of any number, and records are public, so anyone can find out which demo numbers are linked. The blind step shows the mechanism and protects nothing here.
- **Anyone who knows a number can find the wallet linked to it.** That is what the product is for, and it stays true in any later version.
- **Nothing proves that a number is yours.** The number service gives a voucher for a free demo number to any address that asks. That is why only made-up numbers exist here.
- **Another wallet can still pay an address it looked up before an unlink.** Stellar checks the link inside a payment only when the payment goes through the pay contract, as every payment in this app does.
- **A stolen attester key is slowed down, not stopped.** It cannot give a linked number to somebody else for up to 7 days. It can take numbers offline, and it can link numbers that nobody has linked.
- **Linking and paying with a person's own wallet** was checked with a stand-in for the wallet extension, not with an installed extension.
- **Test dollars come from testnet's own market.** When nobody is selling any, the demo wallets have none and pay in XLM.
- **Limits are kept in memory.** Each instance of a service counts on its own. The counts reset when the instance restarts, including a cold start on a host, and they are not shared between instances.
- **A host keeps its own request log.** On a hosted deployment the platform logs requests to the function. An outside wallet's `GET /address` carries the number in the query string, so the host's log can hold it. The app's own check uses a POST with the number in the body.
- **Contract storage has a lifetime.** A record is stored for up to 180 days. The contracts themselves stay on testnet only while someone extends them, which `pnpm chain:keepalive` does.
- **The directory cannot be upgraded.** It has no admin, so a fix means a new deployment and a new address.
- **The contracts are not audited.**
- **A link is forgotten with its tab.** If the tab closes before an unlink, the app cannot unlink that number any more, and the link ends by itself after 24 hours. A demo wallet's key is gone with the tab. A person's own wallet still has its key, and the directory accepts its `revoke` at any time, but the app has no screen for that yet.
- **A wallet can use the standard address only on a public HTTPS domain.** On `localhost` the wallet address service answers curl and the Stellar SDK, not a wallet.

## Hosting

The site and the three services can be served from one origin. The files that describe this are at the repository root: [vercel.json](../vercel.json), [api/svc.js](../api/svc.js) and [.vercelignore](../.vercelignore). The handler is [services/hosted](../services/hosted/README.md).

```mermaid
flowchart LR
  browser["Browser"]
  wallet["Another Stellar wallet"]

  subgraph origin["One origin"]
    files["Static files: the site and the app"]
    fn["One function: api/svc.js"]
  end

  subgraph handler["services/hosted, inside the function"]
    numbers["Number service"]
    blind["Blind lookup service"]
    addresses["Wallet address service"]
  end

  rpc["Soroban RPC on Stellar testnet"]

  browser --> files
  browser -- "paths under /svc" --> fn
  wallet -- "stellar.toml and /address" --> fn
  fn --> numbers
  fn --> blind
  fn --> addresses
  addresses -- "in the same process" --> numbers
  numbers -- "simulated reads" --> rpc
  browser -- "register, revoke, simulated reads" --> rpc
```

### How it is built

1. `vercel.json` installs with `pnpm install --frozen-lockfile` and builds with `pnpm --filter @mergen/hosted run build:all`.
2. `services/hosted/scripts/build-all.mjs` builds `@mergen/core` and `@mergen/sdk`, then the site into `apps/web/dist`, then the handler into one file, `services/hosted/dist/vercel.mjs`.
3. The same script gives the site its three public settings. `VITE_DIRECTORY_CONTRACT_ID` and `VITE_RPC_URL` come from `contracts/testnet.json`. `VITE_DIRECTORY_ATTESTER` is the address of `ATTESTER_SECRET` when the build can read that variable, and the attester in `contracts/testnet.json` otherwise. A variable that is already set wins.
4. `api/svc.js` is the function. It imports `dist/vercel.mjs` and passes every request to it.

### How requests are routed

| Public path                                            | Goes to                                                                                                                  |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `/svc/attester/...`                                    | The function, then the number service                                                                                    |
| `/svc/pepper/...`                                      | The function, then the blind lookup service                                                                              |
| `/svc/wallets/...`                                     | The function, then the wallet address service                                                                            |
| `/address`, `/.well-known/stellar.toml`                | The function, then the wallet address service                                                                            |
| A file of the built site                               | That file                                                                                                                |
| A page (`/`, `/how-it-works`, `/app/pay` and the rest) | That page's own HTML file, served without the `.html` (`cleanUrls`). The same path with a trailing slash redirects to it |
| Any other path                                         | `404.html` with status 404. It loads the same app, which shows the not-found page                                        |

There is no catch-all rewrite to `index.html`: the build writes a file for every page the router knows (see [Page heads and search](#page-heads-and-search)), and a path that is not one of them is a real 404.

`vercel.json` sets a `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` and `Referrer-Policy: no-referrer` on every answer. The policy allows scripts from the site itself and the one inline script of `index.html` (by its hash), and requests to the site itself and the three testnet addresses the app uses; a build that is pointed at other network addresses needs them added there. `vite preview` sends the same headers, and a test keeps the hash and the addresses right. The file also sets `Cache-Control: no-store` on the services, a long cache lifetime on the hashed files under `/assets`, one day (and a week of serving a stale copy while it is refreshed) on the flags and icons, and `X-Robots-Tag: noindex` on the app's pages and on the services.

### Settings

| Name                                 | Default                                 | Purpose                                                        |
| ------------------------------------ | --------------------------------------- | -------------------------------------------------------------- |
| `ATTESTER_SECRET`                    | none                                    | The attester key. A secret, kept in the host's secret settings |
| `DIRECTORY_CONTRACT_ID`              | `directory` in `contracts/testnet.json` | The directory contract                                         |
| `RPC_URL`                            | `rpcUrl` in `contracts/testnet.json`    | Soroban RPC                                                    |
| `DEMO_TTL_HOURS`                     | `24`                                    | How long a demo link lasts                                     |
| `FRIENDBOT_URL`                      | `https://friendbot.stellar.org`         | Where the funding proxy sends its request                      |
| `AUTH_V2`                            | `true`                                  | The form of the voucher's signature                            |
| `FEDERATION_DOMAIN`, `PUBLIC_ORIGIN` | The host and origin of each request     | Pin the wallet address service to one domain                   |

`.vercelignore` keeps `.dev.vars*` and `.env*` out of the upload, so the key reaches the host only through its secret settings.

### How it differs from local development

- **Records are always on Stellar testnet.** There is no stand-in store on a host. Without the attester key the number service answers 503 on every path, and the other two services still answer.
- **The services share one process.** The wallet address service asks the number service without a network hop.
- **Wallet addresses belong to the domain of the request.** `stellar.toml` and the address lookup answer for the host the request came to, so every domain of a deployment works.
- **Limits are per instance.** They are counted in the memory of each function instance, reset on a cold start, and are not shared between instances.
- **The handler logs nothing, and the host logs requests.** Any failure inside the handler becomes 503 `{ "error": "unavailable" }` without a log line. The platform's own request log is outside this code: it can hold the query string of an outside wallet's `GET /address`, which carries a phone number.

### Check a deployment

Replace `<site>` with the deployment's domain.

```sh
curl -s https://<site>/svc/attester/health          # "store":"stellar", the contract and the attester
curl -s https://<site>/.well-known/stellar.toml     # FEDERATION_SERVER on the same domain
MERGEN_ORIGIN=https://<site> pnpm chain:proof       # the unlink proof, run against the deployment
E2E_BASE_URL=https://<site> pnpm --filter @mergen/web e2e   # the browser trail, run against the deployment
```
