# services/pepper: the blind lookup service

The blind lookup service lets an app derive a number's identifier without showing the number to anyone. It receives a **blinded point** (a random-looking point on BLS12-381 that the app made from the number) and returns that point multiplied by its key. It never sees a number, an identifier or the result of a lookup.

The app then checks the answer against the service's public key, removes its own blinding factor and derives the identifier itself. The steps are in [packages/core](../../packages/core/README.md#how-an-identifier-is-derived).

It is a Hono app ([src/app.ts](src/app.ts)) with a Cloudflare Workers entry ([src/index.ts](src/index.ts)). `pnpm dev` runs it with `wrangler dev` on port 8793. The hosted deployment runs the same app inside [services/hosted](../hosted/README.md).

## The key is a published test key

The key is `TEST_KEY` from `@mergen/core`, and its secret is in the repository. Anyone can compute the identifier of any number with it, so in this prototype the blind step protects nothing. It exists so that the whole lookup path runs exactly as it would with a secret key. `GET /health` and `GET /v1/key` both say `"testKey": true`.

## Endpoints

| Method and path     | Request                                                             | Answer                                                         | Errors                                                                        |
| ------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `GET /health`       |                                                                     | 200 `{ "ok": true, "service": "pepper", "testKey": true }`     |                                                                               |
| `GET /v1/key`       |                                                                     | 200 `{ keyVersion: 0, publicKey: "<192 hex>", testKey: true }` | 503 `unavailable`                                                             |
| `POST /v1/evaluate` | `{ "keyVersion": 0, "blinded": "<96 hex: a compressed G1 point>" }` | 200 `{ "evaluated": "<96 hex>" }`                              | 400 `bad_point`, 400 `bad_key_version`, 429 `rate_limited`, 503 `unavailable` |

- `bad_point` covers a body that is not that JSON object, a wrong length, and a point that is off the curve, outside the prime-order subgroup or the identity.
- `503 unavailable` on the last two endpoints means the blind path is switched off (`IDENTIFIER_MODE=hmac-dev`).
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

A client calls `POST /v1/evaluate` through `resolvePhone` in [`@mergen/sdk`](../../packages/sdk/README.md#lookup) when it is given a `pepperUrl`.

## Settings, limits and logging

- `IDENTIFIER_MODE` (in [wrangler.jsonc](wrangler.jsonc), default `bls-test-key`): `hmac-dev` switches the blind path off.
- The limit is 120 evaluations a minute per client address, counted in memory. It resets when the process restarts and is not shared between instances.
- Nothing is logged, and observability is off in `wrangler.jsonc`.

## Test

```sh
pnpm --filter @mergen/pepper test       # 6 tests
pnpm --filter @mergen/pepper typecheck
```

The tests run in the Workers runtime. They cover the health and key answers, one full round trip (the client ends with the same identifier the number service computes directly), bad points, a wrong key version and the preflight answer.
