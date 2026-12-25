# services/attester: the number service

The number service is the **attester** for this prototype's made-up numbers: the party that vouches that a number belongs to a wallet. It hands such a number out and signs a voucher that lets a wallet link it. It also answers who a number leads to, by reading the directory contract.

**It cannot vouch for a real number.** [A contract](../../contracts/telegram-attester) does that, nobody has a key to it, and this service is not asked. [Real numbers](#real-numbers) has the rest.

The attester's key signs vouchers for made-up numbers and nothing else. It never sends a transaction and holds no money: the wallet that links a number sends the transaction and pays the fee.

It is a Hono app ([src/app.ts](src/app.ts)) with a Cloudflare Workers entry ([src/index.ts](src/index.ts)). `pnpm dev` runs it with `wrangler dev` on port 8792. The hosted deployments run the same app inside [services/hosted](../hosted/README.md).

| Where                                      | What                                                                   |
| ------------------------------------------ | ---------------------------------------------------------------------- |
| [src/routes](src/routes)                   | One file per group of endpoints: checks, limits, answers               |
| [src/demo-numbers.ts](src/demo-numbers.ts) | The made-up numbers, the only ones a voucher can be for                |
| [src/chain.ts](src/chain.ts)               | The directory contract: reads, and the voucher's signature             |
| [src/lookup.ts](src/lookup.ts)             | Who a number leads to, and whose word counts for it                    |
| [src/rates.ts](src/rates.ts)               | Live rates, read from Reflector ([src/reflector.ts](src/reflector.ts)) |
| [src/orders.ts](src/orders.ts)             | Triggering a standing order that is due                                |
| [src/stand-in.ts](src/stand-in.ts)         | The local record store, for a machine without a contract               |
| [src/settings.ts](src/settings.ts)         | What the host sets, and which lookup key that makes                    |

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
  "attester": "G…",
  "telegram": "C…"
}
```

`keyVersion` is the version of the key that identifiers are made with; 0 is the published test key. `telegram` is the contract that vouches for real numbers, and is missing where there is none. On the public site there is also `practice`, the one for [practice numbers](#whose-word-counts). With the stand-in store, `"store"` is `"stand-in"` and the fields after it are missing. No secret is ever part of an answer.

## On the main network

With `MERGEN_NETWORK=mainnet` the service only answers lookups.

- It needs `DIRECTORY_CONTRACT_ID`, `ATTESTER_ADDRESS` and a lookup key of its own (`LOOKUP_SECRET` and `LOOKUP_KEY_VERSION`). While one of them is missing or malformed, `/health` and every lookup answer 503. It never falls back to the test key or to the stand-in store.
- It never reads `ATTESTER_SECRET`, so a key that was set there by mistake does nothing. Vouchers for this network are signed on a maintainer's machine ([scripts/mainnet](../../scripts/mainnet/README.md)).
- It never looks at `TELEGRAM_ATTESTER` or `PRACTICE_ATTESTER`: the contracts that check a login are for the test network only. Here the word of its one attester is for every number.
- Everything but lookups answers 404: vouchers, claims, funding, rates and orders.

## Endpoints

| Method and path               | Request                          | Answer                                                             | Errors                                                                                                            |
| ----------------------------- | -------------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `GET /health`                 |                                  | 200, see above                                                     | 503 `unavailable`                                                                                                 |
| `POST /v1/demo/voucher`       | `{ owner, number? }`             | 201 `{ number, voucher }`                                          | 400 `invalid_request` or `not_a_demo_number`, 409 `pool_exhausted` or `taken`, 429 `rate_limited`, 503            |
| `POST /v1/lookup`             | `{ number, shared? }`            | 200 `{ status: "found", record }`, `none`, `expired` or `conflict` | 400 `invalid_number`, 429 `rate_limited`, 503 `unavailable`                                                       |
| `GET /v1/records/:identifier` | 64 hex characters                | 200, the same answers as a lookup                                  | 400 `invalid_identifier`, 429 `rate_limited`, 503 `unavailable`                                                   |
| `GET /v1/rates`               |                                  | 200 `{ at, dollarsPer, groups }`, see [Live rates](#live-rates)    | 429 `rate_limited`, 503 `unavailable`                                                                             |
| `POST /v1/orders/run`         | `{ id }`                         | 200 `{ ran: true, hash }`                                          | 400, 409 `refused` with the contract's `code`, 429 `rate_limited`, 503 `unavailable`, 504 `timeout` with a `hash` |
| `POST /v1/dev/fund`           | `{ address }`                    | 200 `{ funded: true, hash }`                                       | 400 `invalid_request`, 429 `rate_limited`, 502 `friendbot_failed`                                                 |
| `POST /v1/demo/claim`         | `{ owner, ts, sig }`             | 201 `{ number, record }`                                           | 400, 401 `bad_signature`, 409 `pool_exhausted`, 429 `rate_limited`                                                |
| `POST /v1/demo/revoke`        | `{ identifier, owner, ts, sig }` | 200 `{ revoked: true, identifier, revokedAt }`                     | 400, 401 `bad_signature`, 403 `not_owner`, 404 `not_found`                                                        |

- `POST /v1/demo/voucher` exists only where the service holds the attester's key; otherwise it answers 404. With `number` it gives that demo number, when it is free or already this owner's, so that somebody who unlinked a number can have the same one back.
- `POST /v1/demo/claim` and `POST /v1/demo/revoke` exist only with the stand-in store; with records on Stellar they answer 404, because the owner links and unlinks with transactions of their own.
- `number` on a lookup is written as `+` and digits, and has to be possible in its country, which is what the SDK checks before it asks. Anything else is 400 `invalid_number`.
- With records on Stellar, `record.attester` says whose word a record is: this service's attester (`G…`) or the contract for real numbers (`C…`). Both ways to look a number up go by [the same rule](#whose-word-counts).
- An identifier does not say what kind of number it was made from. So `GET /v1/records/:identifier` asks for a record of both, and gives our own only when the identifier is one of the thousand that made-up numbers have. When it first needs those, it works them out, which can take a few seconds.
- `shared: true` on a lookup is for a caller that can pay one customer inside a shared account, such as an exchange's. The record then has a `muxedId`, the customer's number. The [wallet address service](../bridge/README.md) asks this way. Without it, such a number reads as `none`, because a payment to the account alone would reach nobody in it.
- `POST /v1/orders/run` exists only with a `MANDATE_CONTRACT_ID`. Anybody may trigger an order that is due, and the contract decides who is paid, how much and when. The fee comes from an account of its own, whose key is made from the attester's and can do nothing else ([src/orders.ts](src/orders.ts)). The answer comes within 25 seconds: when the transaction is still on its way by then, it is 504 with the transaction's `hash`. An order that the contract refuses (not due, stopped, ended, not there) is answered 409 after one question to the contract, without a transaction.
- `POST /v1/dev/fund` passes a request on to Friendbot. The app uses it only if the browser cannot reach Friendbot itself. Without a `FRIENDBOT_URL` it answers 404.
- Every answer carries `Access-Control-Allow-Origin: *` and, except the rates, `Cache-Control: no-store`. `OPTIONS` is answered with 204, and an unknown path gets 404 `{ "error": "not_found" }`.

## Real numbers

On the test network a person can link their own phone number. Telegram signs an answer that names it, the person's own device makes a proof about that answer, and [a contract](../../contracts/telegram-attester) on Stellar checks both ([how it works](../../docs/ARCHITECTURE.md#proving-a-real-number)).

**This service has no part in it.** Nothing of such a link is sent here: not the number, not the wallet and not what Telegram answered. Of our services only the [blind lookup service](../pepper/README.md) is asked on the way, and what it gets is a blinded point and not a number.

**It could not vouch for one either.** The attester's key signs a voucher in one place, `signVoucher` in [src/chain.ts](src/chain.ts). It takes neither a number nor an identifier, only the place of a made-up number in its range (+44 7700 900 000 to 999), and works the identifier out itself. [src/only-demo-numbers.test.ts](src/only-demo-numbers.test.ts) tries to get around that and reads what was signed.

**It sees a number that somebody asks it about, a real one as well.** `POST /v1/lookup` has the number in its body. So does every question to the [wallet address service](../bridge/README.md), which asks here. The number is used for that one answer, and is not stored or logged. Whoever does not want to show it takes the blind path instead, as the SDK does by default.

### Whose word counts

Anybody can vouch for any number in the directory, and whoever holds our key could do it without this service. So what matters is whose word a reader takes. The SDK has one rule for that, `vouchingFor` in [deployment.ts](../../packages/sdk/src/deployment.ts), and every lookup here goes by it:

| The number                            | Whose record counts           | Its identifier                   |
| ------------------------------------- | ----------------------------- | -------------------------------- |
| Made up, +44 7700 900 000 to 999      | This service's attester       | Version 1                        |
| Practice, +1 212 555 0100 to 0199     | The practice contract alone   | Version 2, with the number in it |
| Any other, with a `TELEGRAM_ATTESTER` | The contract, and nobody else | Version 2, with the number in it |
| Any other, without one                | This service's attester       | Version 1                        |

The row for practice numbers holds where a `PRACTICE_ATTESTER` is set, as on the public site. It is the contract behind [the practice login](../../docs/ARCHITECTURE.md#the-practice-login), and everybody can have it vouch for any number. So this service asks it about those hundred numbers only. An identifier does not say which number it stands for: it is first compared with the hundred. Without this contract they are numbers like any other.

So where there is a contract for real numbers, nobody gets our own word for a real number here, neither by the number nor by its identifier. That includes the real numbers that this service vouched for itself, before the contract took its place: their owners have to link them again.

The contract's word rests on Telegram's, because it is Telegram that says who has which number. It also rests on proofs that nobody outside has checked, on a curve that [has been called insecure](../../SECURITY.md#known-and-not-solved-yet): it is a trial, and not for anything of value. In the sandbox it is worth nothing. The Telegram there is a pretend one whose secret key is published, so anybody can link any number.

## Live rates

`GET /v1/rates` says what one unit of XLM and of some currencies is worth in dollars, for showing an amount in the reader's own money:

```json
{
  "at": "2026-12-17T00:10:00.000Z",
  "dollarsPer": { "XLM": 0.1134, "TRY": 0.0195, "EUR": 1.0698, "BRL": 0.1736 },
  "groups": {
    "xlm": { "pricedAt": "2026-12-17T00:10:00.000Z", "readAt": "2026-12-17T00:11:45.175Z" },
    "currencies": { "pricedAt": "2026-12-17T00:10:00.000Z", "readAt": "2026-12-17T00:11:45.175Z" }
  }
}
```

The prices come from [Reflector](https://reflector.network), a price feed in contracts on Stellar. XLM is read from its feed on the test network, the one the pay contract checks payments against. Currencies are read from its feed on the main network, because the test network's has only a few. Both are read only.

Prices are kept for five minutes, and everybody who asks meanwhile waits for one reading. A reading stops asking for further prices after six seconds, so that servers that stay silent cannot hold an answer up; a price it did not get to keeps the value it had. A price that is missing, or too old (15 minutes for XLM, an hour for a currency), is left out. None is ever made up. Caches may keep the answer for five minutes too.

## A voucher

Without a `number`, `POST /v1/demo/voucher` picks demo numbers at random from +44 7700 900 000 to 999 (never 900 100, the sample) and takes the first one that has no live record in the contract. It asks about one number first, then about 7, 16 and 24 more at once. It answers with the number and a voucher:

```ts
type RegisterVoucher = {
  contractId: string; // the directory contract
  attester: string; // this service's address
  identifier: string; // derived from the number, 64 hex
  owner: string; // the address that asked
  expiresAt: number; // issuedAt + DEMO_TTL_HOURS, in unix seconds
  issuedAt: number;
  authEntry: string; // the attester's signed authorization entry, base64 XDR
};
```

The voucher authorizes one exact `register` call: this contract, this identifier, this owner, these two times. It can be used for about 5 minutes (60 ledgers, and the contract rejects an issue time older than 5 minutes).

A voucher is free: the service gives one to any address that asks, because demo numbers belong to nobody. It asks for no proof of the owner's key, because the contract does: a voucher is of no use to anyone who cannot also sign as the owner.

## Settings

| Name                    | Where it is set                     | Default                               | Purpose                                                                                                                                                                                                    |
| ----------------------- | ----------------------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ATTESTER_SECRET`       | `.dev.vars` (written by `pnpm dev`) | empty                                 | The attester's secret key. Signs vouchers for made-up numbers only. Never read on the main network.                                                                                                        |
| `DIRECTORY_CONTRACT_ID` | `.dev.vars` (written by `pnpm dev`) | empty                                 | The directory contract                                                                                                                                                                                     |
| `MANDATE_CONTRACT_ID`   | `.dev.vars` (written by `pnpm dev`) | empty                                 | The contract that keeps standing orders. With it, `POST /v1/orders/run` is there.                                                                                                                          |
| `RPC_URL`               | `wrangler.jsonc`                    | `https://soroban-testnet.stellar.org` | Soroban RPC                                                                                                                                                                                                |
| `DEMO_TTL_HOURS`        | `wrangler.jsonc`                    | `168`                                 | How long a demo link lasts: a week                                                                                                                                                                         |
| `DEMO_NUMBERS_PER_HOUR` | `wrangler.jsonc`                    | `100`                                 | Made-up numbers for one client in an hour. The hosted bundle gives 30.                                                                                                                                     |
| `FRIENDBOT_URL`         | `wrangler.jsonc`                    | `https://friendbot.stellar.org`       | Where `/v1/dev/fund` sends its request                                                                                                                                                                     |
| `IDENTIFIER_MODE`       | `wrangler.jsonc`                    | `bls-test-key`                        | How identifiers are derived. `hmac-dev` is a labelled fallback.                                                                                                                                            |
| `AUTH_V2`               | `wrangler.jsonc`                    | `true`                                | Signs vouchers in the address-bound form. `false` selects the older form.                                                                                                                                  |
| `SEED_OWNER`, `SEED_AT` | `.dev.vars` (written by `pnpm dev`) | empty                                 | The sample payee of the stand-in store, and when its 90 days began                                                                                                                                         |
| `TELEGRAM_ATTESTER`     | `.dev.vars` (written by `pnpm dev`) | empty                                 | The contract that vouches for real numbers. With it, the attester's own word is for made-up numbers only ([whose word counts](#whose-word-counts)). While it is malformed, no record is read from Stellar. |
| `PRACTICE_ATTESTER`     | not set                             | empty                                 | The contract behind the practice login, for +1 212 555 0100 to 0199 only. While it is malformed, or the same as the one above, no record is read from Stellar.                                             |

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

When there is a second RPC, the first one has 2.5 seconds for a question. If it cannot answer, the second one is asked. "Not linked" is an answer, so no other server is asked after it. The newest ledger, which a voucher needs, is asked for in the same way.

## Limits and logging

- Limits are counters in memory. Per client address: as many vouchers or claims an hour as `DEMO_NUMBERS_PER_HOUR` says, 60 lookups a minute and 2,000 a day, 60 rates a minute, 10 funding requests an hour, 12 orders a minute; the addresses of one IPv6 /64 count as one client, and all the clients of one /48 together get what ten clients get. Per owner: 10 vouchers an hour. Per order: 3 tries a minute. For everyone together: 120 vouchers an hour, 6,000 lookups a minute, and for orders 600 questions to the contract and 60 orders sent a minute. The contract is asked first, as a read, whether it would run an order; one that it refuses is not sent and does not count as sent. Lookups share their allowance with the blind lookup service when both run in one process ([services/limits](../limits/src/index.ts)). They reset when the process restarts and are not shared between instances.
- Nothing is logged: no URL, body, number or identifier. Observability is off in [wrangler.jsonc](wrangler.jsonc).
- A lookup by number means this service sees that number, whether it is made up or real. It stores nothing about it.

## Test

```sh
pnpm --filter @mergenpay/attester test       # 92 tests
pnpm --filter @mergenpay/attester typecheck
```

The tests run in the Workers runtime with a fake Soroban RPC. They cover the three modes: vouchers (free, taken and expired numbers, one asked for by name, an exhausted pool, an unreachable network), lookups, the signed requests of the stand-in store, expiry, and the headers. They cover that nothing gets a voucher for a real number out of this service: no request, no old address and no mistake in its own code. They cover whose word counts for which number, by number and by identifier, and that a record of the practice contract never counts for a real one. They also cover the rates (both feeds, their age, a feed that is away), standing orders, the main network (nothing is signed, handed out or read from the wrong key), a lookup key of the host's own and the second RPC.
