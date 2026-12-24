# @mergenpay/core

The rules every other part of Mergen shares, with no network code: phone number formats and the demo range, the blind evaluation on BLS12-381, how an identifier is derived from a number, and the request and response types that the services and the SDK agree on. ES modules only, with types.

It runs in a browser, in Node 22.12 or newer and in a Cloudflare Worker. Most apps want [`@mergenpay/sdk`](../sdk/README.md), which uses this package and exports what an app needs of it.

```sh
npm install @mergenpay/core
```

## What it exports

Everything is exported from [src/index.ts](src/index.ts).

| Area                | Exports                                                                                                                                                                                                        |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Phone numbers       | `toE164`, `tryToE164`, `formatGrouped`, `isDemoNumber`, `DEMO_RANGE`, `SAMPLE_NUMBER`, `isPracticeNumber`, `PRACTICE_RANGE`, `E164_PATTERN`, `InvalidPhoneNumberError`                                         |
| Blind evaluation    | `hashToPoint`, `randomScalar`, `blind`, `evaluate`, `evaluateDirect`, `unblindAndVerify`, `publicKeyFor`, `decodeG1`, `decodeG2`, `BadPointError`, `VerificationError`, `SUITE`, `DST`, `G1_BYTES`, `G2_BYTES` |
| People              | `picturesOf`, `picturesInWords`, `PICTURES`, `isMark`, `samePictures`                                                                                                                                          |
| Identifier          | `derivePepper`, `deriveIdentifier`, `deriveNumberIdentifier`, `identifierForNumber`, `hmacDevPepper`, `isIdentifier`, `IdentifierVersion`                                                                      |
| A key of one's own  | `newLookupSecret`, `lookupKeyFromHex`, `lookupPublicKeyFromHex`, `publicKeyHex`, `uncompressedPublicKey`, `TEST_LOOKUP_KEY`                                                                                    |
| The test key        | `TEST_KEY`, `TEST_KEY_VERSION`, `HMAC_DEV_KEY_HEX`                                                                                                                                                             |
| Signed-request text | `claimMessage`, `revokeMessage`, `SIGNATURE_WINDOW_SECONDS`                                                                                                                                                    |
| Wire types          | `RecordView`, `LookupRequest`, `LookupResponse`, `ClaimRequest`, `ClaimResponse`, `RevokeRequest`, `RevokeResponse`, `KeyResponse`, `EvaluateRequest`, `EvaluateResponse`, `ErrorBody`, `IdentifierMode`       |
| Bytes               | `bytesToHex`, `hexToBytes`, `bytesToBase64`, `base64ToBytes`, `concatBytes`, `u32be`, `utf8ToBytes`                                                                                                            |

## The pictures of a person

The directory contract draws a 32-bit **mark** for a person when they first get a number. It stays when they move the number to another wallet and changes when anybody else gets the number. `picturesOf(mark)` turns it into three of 128 pictures, 7 bits for each, the lowest first.

```ts
picturesOf(1000064); // [{ id: "fox", emoji: "🦊", en: "fox", tr: "tilki", es: "zorro" }, …]
picturesInWords(1000064, "tr"); // "tilki, zebra, limon", for reading aloud and screen readers
```

The list is frozen: both people must see the same pictures, whatever version of whatever app they use. To tell people apart in code, compare the whole marks.

For other languages the list is data as well: [pictures.json](pictures.json), in the same order. The three places in it are `mark & 127`, `(mark >> 7) & 127` and `(mark >> 14) & 127`.

## How an identifier is derived

The directory contract never stores a phone number. It stores an identifier, derived like this:

1. The input is a number in E.164 form (`E164_PATTERN`, `^\+[1-9][0-9]{6,14}$`).
2. `H = hash_to_G1("tel:" + number)`, with the suite `BLS12381G1_XMD:SHA-256_SSWU_RO_` and the domain separation tag `"MERGEN-V01-CS01-with-" + suite`.
3. The client picks a random `r` and sends `B = r·H`. The service answers `Z = k·B` with its key `k`. The client checks the pairing `e(Z, g2) = e(B, PK)` and computes `S = r⁻¹·Z`.
4. `pepper = HKDF-SHA-256(S, info = "mergen/v1/pepper" ‖ u32be(keyVersion))`, 32 bytes.
5. The identifier is a SHA-256, written as 64 hex characters. There are two, and it depends on who vouches for the number which one is used:

   | Version | How it is made                                                         | Who vouches                                                                                     |
   | ------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
   | 1       | `SHA-256("mergen/v1/id" ‖ u32be(keyVersion) ‖ pepper)`                 | Somebody with a key: the demo's number service, or your own attester                            |
   | 2       | `SHA-256("mergen/v2/id" ‖ u32be(keyVersion) ‖ pepper ‖ u56be(digits))` | The contract that checks [what Telegram has signed](../../docs/INTEGRATE.md#real-phone-numbers) |

   `digits` is the number without its plus, read as a whole number and written in 7 bytes, the highest first. Version 2 and `deriveNumberIdentifier` are there since 0.3.0.

In version 1, whoever vouches says which number an identifier belongs to. In version 2 the number is inside, so a zero-knowledge proof can show it. That matters because anybody can ask for the pepper of anybody's number: without the number in it, a person could prove a login of their own and link somebody else's identifier. `deriveIdentifier` makes version 1 and `deriveNumberIdentifier` version 2. In `@mergenpay/sdk`, `vouchingFor` says which one counts.

A party that already knows the number and the key (the number service, for the demo numbers it hands out) computes the same value directly with `identifierForNumber`.

`TEST_KEY` is a **published test key**: its secret is in [src/test-key.ts](src/test-key.ts). With it anyone can compute the identifier of any number, so identifiers made with it hide nothing. It is for development and tests (`pnpm dev` uses it), with made-up numbers only. The blind steps run exactly as they do with a secret key.

Every other deployment has a key of its own; the public demo does. `newLookupSecret()` makes the secret once, offline, and `lookupKeyFromHex(secret, version)` turns it into a key, with a version from 1. The lookup service keeps the secret. Clients get only the public part (`lookupPublicKeyFromHex`), and the directory contract stores that part uncompressed (`uncompressedPublicKey`).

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
} from "@mergenpay/core";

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
- `PRACTICE_RANGE` is +1 212 555 0100 to 0199, which North America keeps for fiction, and `isPracticeNumber` tests membership. Whoever names the contract behind [the practice login](../sdk/README.md#the-practice-login) takes its word for these numbers only.
- `formatGrouped("+447700900100")` returns `"+44 7700 900 100"`.

## Test

```sh
pnpm --filter @mergenpay/core test
pnpm --filter @mergenpay/core typecheck
pnpm --filter @mergenpay/core build      # writes dist/, which the other workspaces import
```

The tests cover the phone formats and the demo range, the hash to the curve against the RFC 9380 known answer, the blind round trip and every answer it must reject, bad points, both identifiers against fixed vectors and an independent WebCrypto computation, and the exact signed-request text.
