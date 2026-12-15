# @mergen/core

The rules every other part of Mergen shares, with no network code: phone number formats and the demo range, the blind evaluation on BLS12-381, how an identifier is derived from a number, and the request and response types that the services and the SDK agree on.

It runs in a browser, in Node and in a Cloudflare Worker. It is a workspace package and is not published to npm.

## What it exports

Everything is exported from [src/index.ts](src/index.ts).

| Area                | Exports                                                                                                                                                                                                        |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Phone numbers       | `toE164`, `tryToE164`, `formatGrouped`, `isDemoNumber`, `DEMO_RANGE`, `SAMPLE_NUMBER`, `E164_PATTERN`, `InvalidPhoneNumberError`                                                                               |
| Blind evaluation    | `hashToPoint`, `randomScalar`, `blind`, `evaluate`, `evaluateDirect`, `unblindAndVerify`, `publicKeyFor`, `decodeG1`, `decodeG2`, `BadPointError`, `VerificationError`, `SUITE`, `DST`, `G1_BYTES`, `G2_BYTES` |
| Identifier          | `derivePepper`, `deriveIdentifier`, `identifierForNumber`, `hmacDevPepper`, `isIdentifier`                                                                                                                     |
| A key of one's own  | `newLookupSecret`, `lookupKeyFromHex`, `lookupPublicKeyFromHex`, `publicKeyHex`, `uncompressedPublicKey`, `TEST_LOOKUP_KEY`                                                                                    |
| The test key        | `TEST_KEY`, `TEST_KEY_VERSION`, `HMAC_DEV_KEY_HEX`                                                                                                                                                             |
| Signed-request text | `claimMessage`, `revokeMessage`, `SIGNATURE_WINDOW_SECONDS`                                                                                                                                                    |
| Wire types          | `RecordView`, `LookupRequest`, `LookupResponse`, `ClaimRequest`, `ClaimResponse`, `RevokeRequest`, `RevokeResponse`, `KeyResponse`, `EvaluateRequest`, `EvaluateResponse`, `ErrorBody`, `IdentifierMode`       |
| Bytes               | `bytesToHex`, `hexToBytes`, `bytesToBase64`, `base64ToBytes`, `concatBytes`, `u32be`, `utf8ToBytes`                                                                                                            |

## How an identifier is derived

The directory contract never stores a phone number. It stores an identifier, derived like this:

1. The input is a number in E.164 form (`E164_PATTERN`, `^\+[1-9][0-9]{6,14}$`).
2. `H = hash_to_G1("tel:" + number)`, with the suite `BLS12381G1_XMD:SHA-256_SSWU_RO_` and the domain separation tag `"MERGEN-V01-CS01-with-" + suite`.
3. The client picks a random `r` and sends `B = r·H`. The service answers `Z = k·B` with its key `k`. The client checks the pairing `e(Z, g2) = e(B, PK)` and computes `S = r⁻¹·Z`.
4. `pepper = HKDF-SHA-256(S, info = "mergen/v1/pepper" ‖ u32be(keyVersion))`, 32 bytes.
5. `identifier = SHA-256("mergen/v1/id" ‖ u32be(keyVersion) ‖ pepper)`, written as 64 hex characters.

A party that already knows the number and the key (the number service, for the demo numbers it hands out) computes the same value directly with `identifierForNumber`.

`TEST_KEY` is a **published test key**: its secret is in [src/test-key.ts](src/test-key.ts). With it anyone can compute the identifier of any number, so identifiers hide nothing in the demo. The blind steps still run exactly as they would with a secret key.

A deployment of its own has a key of its own: `newLookupSecret()` makes the secret once, offline, and `lookupKeyFromHex(secret, version)` turns it into a key, with a version from 1. The lookup service keeps the secret. Clients get only the public part (`lookupPublicKeyFromHex`), and the directory contract stores that part uncompressed (`uncompressedPublicKey`).

## Example

```ts
import {
  SAMPLE_NUMBER,
  TEST_KEY,
  blind,
  deriveIdentifier,
  derivePepper,
  evaluate,
  identifierForNumber,
  toE164,
  unblindAndVerify,
} from "@mergen/core";

const number = toE164("07700 900100", "GB"); // "+447700900100"

// Client: blind the number. Only `blinded` (48 bytes) would leave the device.
const { blinded, r } = blind(number);

// Service: multiply the point by its key. It never sees the number.
const evaluated = evaluate(blinded, TEST_KEY.secretKey);

// Client: check the answer against the service's public key, remove r, derive the identifier.
const S = unblindAndVerify(evaluated, r, blinded, TEST_KEY.publicKey);
const identifier = deriveIdentifier(derivePepper(S, TEST_KEY.keyVersion), TEST_KEY.keyVersion);

// The same value, computed by a party that knows the number and the key.
identifier === identifierForNumber(SAMPLE_NUMBER, TEST_KEY.secretKey, TEST_KEY.keyVersion); // true
// identifier is "c50d6d5b11641d167c57a3626292628f5e37207e435ed033a44b56bc394aac2e"
```

`unblindAndVerify` throws `VerificationError` when the answer was not made with the key behind the public key it is given, and `decodeG1` throws `BadPointError` for a point that is off the curve, outside the subgroup or the identity.

## Phone numbers

- `toE164(input, defaultCountry?)` returns the E.164 form or throws `InvalidPhoneNumberError`; `tryToE164` returns `null` instead. Both accept a number that `libphonenumber-js` calls possible, because the demo range is possible but not valid.
- `DEMO_RANGE` is +44 7700 900 000 to +44 7700 900 999, a range reserved for fiction. `isDemoNumber` tests membership, and `SAMPLE_NUMBER` is +44 7700 900 100.
- `formatGrouped("+447700900100")` returns `"+44 7700 900 100"`.

## Test

```sh
pnpm --filter @mergen/core test       # 33 tests
pnpm --filter @mergen/core typecheck
pnpm --filter @mergen/core build      # writes dist/, which the other workspaces import
```

The tests cover the phone formats and the demo range, the hash to the curve against the RFC 9380 known answer, the blind round trip and every answer it must reject, bad points, the identifier against fixed vectors and an independent WebCrypto computation, and the exact signed-request text.
