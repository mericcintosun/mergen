# services/pepper: the blind lookup service

The blind lookup service lets an app derive a number's identifier without showing the number to anyone. It receives a **blinded point** (a random-looking point on BLS12-381 that the app made from the number) and returns that point multiplied by its key. It never sees a number, an identifier or the result of a lookup.

The app then checks the answer against the service's public key, removes its own blinding factor and derives the identifier itself. It does so to look a number up, and also before it links [a real one](../../docs/ARCHITECTURE.md#proving-a-real-number): this is the only service of ours that is asked then, and it is not told the number. The steps are in [packages/core](../../packages/core/README.md#how-an-identifier-is-derived).

It is a Hono app ([src/app.ts](src/app.ts)) with a Cloudflare Workers entry ([src/index.ts](src/index.ts)). `pnpm dev` runs it with `wrangler dev` on port 8793. The hosted deployments run the same app inside [services/hosted](../hosted/README.md).

## Which key it uses

**The published test key, unless it is given another one.** That is `TEST_KEY` from `@mergenpay/core`, and its secret is in the repository. Anyone can compute the identifier of any number with it, so there the blind step protects nothing. It exists so that the whole lookup path runs exactly as it would with a secret key. `GET /health` and `GET /v1/key` both say `"testKey": true`.

**A key of the host's own**, when `LOOKUP_SECRET` and `LOOKUP_KEY_VERSION` are set. Both endpoints then name its public half and its version, and say `"testKey": false`. The [number service](../attester/README.md) of the same host needs the same two settings, or the two services would look for one number in two places.

If that key is malformed, every endpoint answers 503. The same happens on the main network (`MERGEN_NETWORK=mainnet`) while there is no key. The test key never takes the place of a key that should be there.

A secret key does not stop guessing: there are only so many phone numbers, and anyone may ask this service about each of them. The limit below slows that down and does not prevent it.

## Endpoints

| Method and path     | Request                                                             | Answer                                                                | Errors                                                                        |
| ------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `GET /health`       |                                                                     | 200 `{ ok: true, service: "pepper", keyVersion, publicKey, testKey }` | 503 `unavailable`                                                             |
| `GET /v1/key`       |                                                                     | 200 `{ keyVersion: 0, publicKey: "<192 hex>", testKey: true }`        | 503 `unavailable`                                                             |
| `POST /v1/evaluate` | `{ "keyVersion": 0, "blinded": "<96 hex: a compressed G1 point>" }` | 200 `{ "evaluated": "<96 hex>" }`                                     | 400 `bad_point`, 400 `bad_key_version`, 429 `rate_limited`, 503 `unavailable` |

- `keyVersion` is the version of the key in use. A request that names another version gets `bad_key_version`.
- `bad_point` covers a body that is not that JSON object, a wrong length, and a point that is off the curve, outside the prime-order subgroup or the identity.
- `503 unavailable` means there is no usable key (see above). On the last two endpoints it can also mean that the blind path is switched off (`IDENTIFIER_MODE=hmac-dev`).
- Every answer carries `Access-Control-Allow-Origin: *` and `Cache-Control: no-store`, and `OPTIONS` is answered with 204.

## Example

```sh
curl -s http://localhost:8793/v1/key
```

```json
{
  "keyVersion": 0,
  "publicKey": "b631cd0775ef14c412eaefd45e2c575102bed12995041cabeaacfca07186fdd14544948a8f2680289be3323f11f4952017a0dda55f114d004525810dcdc248d5ab80effad9b192d0209866dabd0709abbd546c1947f3c90f6a9c8d4e620c151c",
  "testKey": true
}
```

A client calls `POST /v1/evaluate` through `resolvePhone` in [`@mergenpay/sdk`](../../packages/sdk/README.md) when it is given a `pepperUrl`.

## Settings, limits and logging

| Name                 | Default                                             | Purpose                                                                       |
| -------------------- | --------------------------------------------------- | ----------------------------------------------------------------------------- |
| `IDENTIFIER_MODE`    | `bls-test-key`, in [wrangler.jsonc](wrangler.jsonc) | `hmac-dev` switches the blind path off                                        |
| `LOOKUP_SECRET`      | empty: the published test key                       | The secret of a key of the host's own: 64 hex characters. Never in an answer. |
| `LOOKUP_KEY_VERSION` | empty                                               | The version of that key, a whole number from 1                                |
| `MERGEN_NETWORK`     | empty                                               | `mainnet`: the host must have a key of its own                                |

- The number of answers is what keeps somebody from working through all phone numbers there are. One client gets 60 a minute and 2,000 a day, where the addresses of one IPv6 /64 count as one client, and all the clients of one /48 together get what ten clients get; everybody together gets 6,000 a minute. Lookups by number count against the same allowance when both services run in one process. The counters ([services/limits](../limits/src/index.ts)) are in memory: they reset when the process restarts and are not shared between instances.
- Nothing is logged, and observability is off in `wrangler.jsonc`.

## Test

```sh
pnpm --filter @mergenpay/pepper test       # 12 tests
pnpm --filter @mergenpay/pepper typecheck
```

The tests run in the Workers runtime. They cover the health and key answers, one full round trip (the client ends with the same identifier the number service computes directly), bad points, a wrong key version and the preflight answer. With a key of the host's own they cover the same round trip, that the test key no longer fits, and the 503 when that key is missing on the main network or malformed.
