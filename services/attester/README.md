# services/attester: the number service

The number service is the **attester** of this prototype: the party that vouches that a number belongs to a wallet. It hands out made-up demo numbers, signs a voucher that lets a wallet link one, and answers lookups by reading the directory contract.

It never sends a transaction and holds no money. The wallet that links a number sends the transaction and pays the fee.

It is a Hono app ([src/app.ts](src/app.ts)) with a Cloudflare Workers entry ([src/index.ts](src/index.ts)). `pnpm dev` runs it with `wrangler dev` on port 8792. The hosted deployments run the same app inside [services/hosted](../hosted/README.md).

## Three modes

| Mode                 | When                                                                                                                 | Where records are                                                                                                   |
| -------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Records on Stellar   | `DIRECTORY_CONTRACT_ID` and `ATTESTER_SECRET` are both set and well formed                                           | The directory contract on Stellar testnet. This is the mode `pnpm dev` sets up.                                     |
| Reading only         | `DIRECTORY_CONTRACT_ID` is set, and `ATTESTER_ADDRESS` names the attester instead of its key                         | The same contract. The service answers lookups and signs nothing. The main network always runs this way.            |
| Local stand-in store | The contract or the attester is missing or malformed, for example when testnet could not be reached on the first run | A local Durable Object ([src/record-store.ts](src/record-store.ts)). Not on Stellar, and never on the main network. |

`GET /health` says which network, which lookup key and which store are in use:

```sh
curl -s http://localhost:8792/health
```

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

`keyVersion` is the version of the key that identifiers are made with; 0 is the published test key. With the stand-in store, `"store"` is `"stand-in"` and the last two fields are missing. No secret is ever part of an answer.

## On the main network

With `MERGEN_NETWORK=mainnet` the service only answers lookups.

- It needs `DIRECTORY_CONTRACT_ID`, `ATTESTER_ADDRESS` and a lookup key of its own (`LOOKUP_SECRET` and `LOOKUP_KEY_VERSION`). While one of them is missing or malformed, `/health` and every lookup answer 503. It never falls back to the test key or to the stand-in store.
- It never reads `ATTESTER_SECRET`, so a key that was set there by mistake does nothing. Vouchers for this network are signed on a maintainer's machine ([scripts/mainnet](../../scripts/mainnet/README.md)).
- The voucher, claim, revoke and funding endpoints answer 404.

## Endpoints

| Method and path               | Request                          | Answer                                                             | Errors                                                                             |
| ----------------------------- | -------------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| `GET /health`                 |                                  | 200, see above                                                     | 503 `unavailable`                                                                  |
| `POST /v1/demo/voucher`       | `{ "owner": "G…" }`              | 201 `{ number, voucher }`                                          | 400 `invalid_request`, 409 `pool_exhausted`, 429 `rate_limited`, 503 `unavailable` |
| `POST /v1/lookup`             | `{ "number": "+44…" }`           | 200 `{ status: "found", record }`, `none`, `expired` or `conflict` | 400 `invalid_number`, 429 `rate_limited`, 503 `unavailable`                        |
| `GET /v1/records/:identifier` | 64 hex characters                | 200, the same answers as a lookup                                  | 400 `invalid_identifier`, 429 `rate_limited`, 503 `unavailable`                    |
| `POST /v1/dev/fund`           | `{ "address": "G…" }`            | 200 `{ funded: true, hash }`                                       | 400 `invalid_request`, 429 `rate_limited`, 502 `friendbot_failed`                  |
| `POST /v1/demo/claim`         | `{ owner, ts, sig }`             | 201 `{ number, record }`                                           | 400, 401 `bad_signature`, 409 `pool_exhausted`, 429 `rate_limited`                 |
| `POST /v1/demo/revoke`        | `{ identifier, owner, ts, sig }` | 200 `{ revoked: true, identifier, revokedAt }`                     | 400, 401 `bad_signature`, 403 `not_owner`, 404 `not_found`                         |

- `POST /v1/demo/voucher` exists only where the service holds the attester's key; otherwise it answers 404.
- `POST /v1/demo/claim` and `POST /v1/demo/revoke` exist only with the stand-in store; with records on Stellar they answer 404, because the owner links and unlinks with transactions of their own.
- `POST /v1/dev/fund` passes a request on to Friendbot. The app uses it only if the browser cannot reach Friendbot itself. Without a `FRIENDBOT_URL` it answers 404.
- Every answer carries `Access-Control-Allow-Origin: *` and `Cache-Control: no-store`, `OPTIONS` is answered with 204, and an unknown path gets 404 `{ "error": "not_found" }`.

## A voucher

`POST /v1/demo/voucher` picks demo numbers at random from +44 7700 900 000 to 999 (never 900 100, the sample) and takes the first one that has no live record in the contract. It asks about one number first, then about 7, 16 and 24 more at once. It answers with the number and a voucher:

```ts
type RegisterVoucher = {
  contractId: string; // the directory contract
  attester: string; // this service's address
  identifier: string; // derived from the demo number, 64 hex
  owner: string; // the address that asked
  expiresAt: number; // issuedAt + DEMO_TTL_HOURS, in unix seconds
  issuedAt: number;
  authEntry: string; // the attester's signed authorization entry, base64 XDR
};
```

The voucher authorizes one exact `register` call: this contract, this identifier, this owner, these two times. It can be used for about 5 minutes (60 ledgers, and the contract rejects an issue time older than 5 minutes).

A voucher is free: the service gives one to any address that asks, because demo numbers belong to nobody. It asks for no proof of the owner's key, because the contract does: a voucher is of no use to anyone who cannot also sign as the owner.

## Settings

| Name                    | Where it is set                     | Default                               | Purpose                                                                         |
| ----------------------- | ----------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------- |
| `ATTESTER_SECRET`       | `.dev.vars` (written by `pnpm dev`) | empty                                 | The attester's secret key. Signs vouchers only. Never read on the main network. |
| `DIRECTORY_CONTRACT_ID` | `.dev.vars` (written by `pnpm dev`) | empty                                 | The directory contract                                                          |
| `RPC_URL`               | `wrangler.jsonc`                    | `https://soroban-testnet.stellar.org` | Soroban RPC                                                                     |
| `DEMO_TTL_HOURS`        | `wrangler.jsonc`                    | `24`                                  | How long a demo link lasts                                                      |
| `FRIENDBOT_URL`         | `wrangler.jsonc`                    | `https://friendbot.stellar.org`       | Where `/v1/dev/fund` sends its request                                          |
| `IDENTIFIER_MODE`       | `wrangler.jsonc`                    | `bls-test-key`                        | How identifiers are derived. `hmac-dev` is a labelled fallback.                 |
| `AUTH_V2`               | `wrangler.jsonc`                    | `true`                                | Signs vouchers in the address-bound form. `false` selects the older form.       |
| `SEED_OWNER`, `SEED_AT` | `.dev.vars` (written by `pnpm dev`) | empty                                 | The sample payee of the stand-in store, and when its 90 days began              |

`.dev.vars` is ignored by git. Never commit it, and never put the key on a command line.

The local Worker needs none of the next ones. They are for a host that only reads, has a lookup key of its own or runs on the main network.

| Name                                  | Default                                                    | Purpose                                                                                                                                                               |
| ------------------------------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MERGEN_NETWORK`                      | empty                                                      | `mainnet` is Stellar's main network. Anything else is the test network.                                                                                               |
| `ATTESTER_ADDRESS`                    | empty                                                      | The attester's public address, for a host without its key. Ignored next to `ATTESTER_SECRET`.                                                                         |
| `LOOKUP_SECRET`, `LOOKUP_KEY_VERSION` | empty: the published test key                              | A lookup key of the host's own: 64 hex characters, which are a secret, and a whole number from 1. The [blind lookup service](../pepper/README.md) needs the same two. |
| `RPC_URL_FALLBACK`                    | empty; `https://rpc.lightsail.network` on the main network | A second Soroban RPC for reads                                                                                                                                        |
| `NETWORK_PASSPHRASE`                  | the passphrase of Stellar testnet                          | The passphrase of another test network. Ignored on the main network.                                                                                                  |

On the main network `RPC_URL` is `https://mainnet.sorobanrpc.com` unless it is set.

When there is a second RPC, the first one has 2.5 seconds for a question. If it cannot answer, the second one is asked once. "Not linked" is an answer, so it is never asked twice.

## Limits and logging

- Limits are counters in memory. Per client address: 30 vouchers or claims an hour, 120 lookups a minute, 10 funding requests an hour; the addresses of one IPv6 /64 count as one client. Per owner: 10 vouchers an hour. For everyone together: 240 vouchers an hour, so that the pool of 999 numbers cannot go within the hour. They reset when the process restarts and are not shared between instances.
- Nothing is logged: no URL, body, number or identifier. Observability is off in [wrangler.jsonc](wrangler.jsonc).
- A lookup by number means this service sees that number. It stores nothing about it.

## Test

```sh
pnpm --filter @mergen/attester test       # 44 tests
pnpm --filter @mergen/attester typecheck
```

The tests run in the Workers runtime with a fake Soroban RPC. They cover the three modes: vouchers (free, taken and expired numbers, an exhausted pool, an unreachable network), lookups, the signed requests of the stand-in store, expiry, and the headers. They also cover the main network (nothing is signed, handed out or read from the wrong key), a lookup key of the host's own and the second RPC.
