# services/attester: the number service

The number service is the **attester** of this prototype: the party that vouches that a number belongs to a wallet. It hands out made-up demo numbers, signs a voucher that lets a wallet link one, and answers lookups by reading the directory contract.

It never sends a transaction and holds no money. The wallet that links a number sends the transaction and pays the fee.

It is a Hono app ([src/app.ts](src/app.ts)) with a Cloudflare Workers entry ([src/index.ts](src/index.ts)). `pnpm dev` runs it with `wrangler dev` on port 8792. The hosted deployment runs the same app inside [services/hosted](../hosted/README.md).

## Two modes

| Mode                 | When                                                                                      | Where records are                                                                    |
| -------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Records on Stellar   | `DIRECTORY_CONTRACT_ID` and `ATTESTER_SECRET` are both set and well formed                | The directory contract on Stellar testnet. This is the mode `pnpm dev` sets up.      |
| Local stand-in store | Either setting is missing, for example when testnet could not be reached on the first run | A local Durable Object ([src/record-store.ts](src/record-store.ts)). Not on Stellar. |

`GET /health` says which mode is on:

```sh
curl -s http://localhost:8792/health
```

```json
{ "ok": true, "service": "attester", "store": "stellar", "contractId": "C…", "attester": "G…" }
```

In the other mode the answer is `{ "ok": true, "service": "attester", "store": "stand-in" }`. The key is never part of an answer.

## Endpoints

| Method and path               | Request                          | Answer                                                             | Errors                                                                             |
| ----------------------------- | -------------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| `GET /health`                 |                                  | 200, see above                                                     |                                                                                    |
| `POST /v1/demo/voucher`       | `{ "owner": "G…" }`              | 201 `{ number, voucher }`                                          | 400 `invalid_request`, 409 `pool_exhausted`, 429 `rate_limited`, 503 `unavailable` |
| `POST /v1/lookup`             | `{ "number": "+44…" }`           | 200 `{ status: "found", record }`, `none`, `expired` or `conflict` | 400 `invalid_number`, 429 `rate_limited`, 503 `unavailable`                        |
| `GET /v1/records/:identifier` | 64 hex characters                | 200, the same answers as a lookup                                  | 400 `invalid_identifier`, 429 `rate_limited`, 503 `unavailable`                    |
| `POST /v1/dev/fund`           | `{ "address": "G…" }`            | 200 `{ funded: true, hash }`                                       | 400 `invalid_request`, 429 `rate_limited`, 502 `friendbot_failed`                  |
| `POST /v1/demo/claim`         | `{ owner, ts, sig }`             | 201 `{ number, record }`                                           | 400, 401 `bad_signature`, 409 `pool_exhausted`, 429 `rate_limited`                 |
| `POST /v1/demo/revoke`        | `{ identifier, owner, ts, sig }` | 200 `{ revoked: true, identifier, revokedAt }`                     | 400, 401 `bad_signature`, 403 `not_owner`, 404 `not_found`                         |

- `POST /v1/demo/voucher` exists only with records on Stellar; in the other mode it answers 404.
- `POST /v1/demo/claim` and `POST /v1/demo/revoke` exist only with the stand-in store; with records on Stellar they answer 404, because the owner links and unlinks with transactions of their own.
- `POST /v1/dev/fund` passes a request on to Friendbot. The app uses it only if the browser cannot reach Friendbot itself.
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
| `ATTESTER_SECRET`       | `.dev.vars` (written by `pnpm dev`) | empty                                 | The attester's secret key. The only secret in the project. Signs vouchers only. |
| `DIRECTORY_CONTRACT_ID` | `.dev.vars` (written by `pnpm dev`) | empty                                 | The directory contract                                                          |
| `RPC_URL`               | `wrangler.jsonc`                    | `https://soroban-testnet.stellar.org` | Soroban RPC                                                                     |
| `DEMO_TTL_HOURS`        | `wrangler.jsonc`                    | `24`                                  | How long a demo link lasts                                                      |
| `FRIENDBOT_URL`         | `wrangler.jsonc`                    | `https://friendbot.stellar.org`       | Where `/v1/dev/fund` sends its request                                          |
| `IDENTIFIER_MODE`       | `wrangler.jsonc`                    | `bls-test-key`                        | How identifiers are derived. `hmac-dev` is a labelled fallback.                 |
| `AUTH_V2`               | `wrangler.jsonc`                    | `true`                                | Signs vouchers in the address-bound form. `false` selects the older form.       |
| `SEED_OWNER`, `SEED_AT` | `.dev.vars` (written by `pnpm dev`) | empty                                 | The sample payee of the stand-in store, and when its 90 days began              |

`.dev.vars` is ignored by git. Never commit it, and never put the key on a command line.

## Limits and logging

- Limits are counters in memory. Per client address: 30 vouchers or claims an hour, 120 lookups a minute, 10 funding requests an hour; the addresses of one IPv6 /64 count as one client. Per owner: 10 vouchers an hour. For everyone together: 240 vouchers an hour, so that the pool of 999 numbers cannot go within the hour. They reset when the process restarts and are not shared between instances.
- Nothing is logged: no URL, body, number or identifier. Observability is off in [wrangler.jsonc](wrangler.jsonc).
- A lookup by number means this service sees that number. It stores nothing about it.

## Test

```sh
pnpm --filter @mergen/attester test       # 30 tests
pnpm --filter @mergen/attester typecheck
```

The tests run in the Workers runtime with a fake Soroban RPC. They cover both modes: vouchers (free, taken and expired numbers, an exhausted pool, an unreachable network), lookups, the signed requests of the stand-in store, expiry, and the headers.
