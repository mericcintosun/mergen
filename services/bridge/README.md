# services/bridge: the wallet address service

The wallet address service is a SEP-0002 federation server. It lets a Stellar wallet that knows nothing about Mergen turn `+447700900100*<domain>` into a wallet address, the way it resolves any other federation address.

It keeps no records. For every question it asks the [number service](../attester/README.md), which reads the directory contract. A made-up number is found by the word of our own attester, and a real one by the word of [the contract that vouches for those](../attester/README.md#whose-word-counts).

**Both services see every number that is asked for here, a real one as well.** The standard has no way to ask without it. Neither of them stores or logs it, and an app that uses the [SDK](../../packages/sdk/README.md) does not have to ask here.

It is one request handler ([src/app.ts](src/app.ts)) with a Cloudflare Workers entry ([src/index.ts](src/index.ts)). `pnpm dev` runs it with `wrangler dev` on port 8791. The hosted deployments run the same handler inside [services/hosted](../hosted/README.md).

## Endpoints

| Method and path                                                      | Answer                                                                                                                                             |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /.well-known/stellar.toml`                                      | 200, `text/plain`: `FEDERATION_SERVER="<PUBLIC_ORIGIN>/address"` and the passphrase of the network                                                 |
| `GET /address?q=+<number>*<domain>&type=name`                        | 200 `{ stellar_address, account_id }`, and on the test network `memo_type: "text", memo: "TESTNET"` (see also [Shared accounts](#shared-accounts)) |
| `POST /address` with `{ "q": "+<number>*<domain>", "type": "name" }` | The same answer as the GET. Only a number that nobody has linked gets 200 `{ "linked": false }` instead of the 404                                 |
| `GET /health`                                                        | 200 `{ "ok": true, "service": "bridge" }`                                                                                                          |
| Any miss                                                             | 404 `{"detail":"not found"}`                                                                                                                       |
| The number service cannot be reached                                 | 503 `{"detail":"unavailable"}`                                                                                                                     |

Wallets use the GET, as SEP-0002 defines it, and that puts the number in the query string. The POST is for a caller that must keep the number out of a URL: the Mergen app uses it for the check it runs after a made-up number is unlinked. A POST reads its body only (at most 1024 bytes) and ignores any query string.

## Which network

SEP-0002 has no field for the network, so an answer cannot say where its address belongs. An answer for the test network therefore carries the memo `TESTNET`: a warning for someone whose wallet is on the main network.

With `MERGEN_NETWORK=mainnet` the service answers for Stellar's main network. `stellar.toml` then names that network's passphrase, and answers carry no memo, so a payment goes out as the sender wrote it. The only other difference is the time limit in the [serving rules](#serving-rules).

## Shared accounts

A number can lead to one customer inside a shared account, such as an exchange's. Then the answer is the account, with the customer's number as its memo: `memo_type: "id", memo: "4150000"`, on either network. The standard has these fields for exactly that, and a wallet fills the memo in by itself, so nobody can forget it. On the test network this memo takes the place of `TESTNET`.

If the customer's number cannot be read, the answer is the usual 404: money sent to the account alone would reach it and nobody in it.

## Example

With `pnpm dev` running:

```sh
curl -s http://localhost:8791/.well-known/stellar.toml
```

```text
FEDERATION_SERVER="http://localhost:8791/address"
NETWORK_PASSPHRASE="Test SDF Network ; September 2015"
```

```sh
curl -s 'http://localhost:8791/address?q=%2B447700900100*sandbox.localhost&type=name'
```

```json
{
  "stellar_address": "+447700900100*sandbox.localhost",
  "account_id": "G…",
  "memo_type": "text",
  "memo": "TESTNET"
}
```

The Stellar SDK's own client gets the same answer: `new Federation.Server("http://localhost:8791/address", "sandbox.localhost", { allowHttp: true }).resolveAddress("+447700900100*sandbox.localhost")`.

A wallet can only reach this service on a public HTTPS domain. On `localhost` it answers curl and the SDK, not a wallet.

## Serving rules

Wallets and the Stellar SDK depend on these, and the tests pin each one.

- Every answer carries `Access-Control-Allow-Origin: *` and `Cache-Control: no-store`, the 404 and the 503 included. `OPTIONS` is answered with 204.
- There is never a redirect: `/address/` is a 404.
- The name must be `+` followed by 8 to 15 digits. The domain must equal `FEDERATION_DOMAIN`, in any letter case.
- In a query string, a leading space in `q` is read as `+`, because a literal `+` arrives as a space. `%2B` works as sent.
- Every miss gets the same 404, byte for byte: an unknown, unlinked or expired number, a short name, another domain, `type=id` or any other type, a missing `q`, a body that is not that JSON object, an unknown path, any other method. A caller cannot tell these apart. A POST has one exception: a number without a live record gets 200 `{ "linked": false }`, the same bytes for an unknown, an unlinked and an expired one.
- Only a record owned by a `G…` address is served.
- The number service must answer within 2.5 seconds, or the answer is the 503. On the main network it has 6 seconds, because there it may have to ask a second Stellar server.
- Nothing is logged: not a URL, not a body, not a number. Observability is off in [wrangler.jsonc](wrangler.jsonc). A host that runs this service keeps its own request log, which this code does not control; see [services/hosted](../hosted/README.md#how-it-differs-from-local-development).

## Settings

| Name                | Default in `wrangler.jsonc` | Purpose                                                                |
| ------------------- | --------------------------- | ---------------------------------------------------------------------- |
| `FEDERATION_DOMAIN` | `sandbox.localhost`         | The domain after the `*` in the addresses this service answers for     |
| `PUBLIC_ORIGIN`     | `http://localhost:8791`     | This service's own origin, written into `stellar.toml`                 |
| `ATTESTER`          | a service binding           | The number service, reached without a network hop                      |
| `ATTESTER_ORIGIN`   | `http://localhost:8792`     | The number service's origin, used when the binding is missing          |
| `MERGEN_NETWORK`    | not set                     | `mainnet` is Stellar's main network. Anything else is the test network |

## Test

```sh
pnpm --filter @mergenpay/bridge test       # 27 tests
pnpm --filter @mergenpay/bridge typecheck
```

The tests run in the Workers runtime with a fake number service. They cover `stellar.toml`, the GET and the POST lookups, every kind of miss, the answer after an unlink, shared accounts, the 503 and the preflight answer, and what is different on the main network: the passphrase, no memo and the longer time limit.
