# Changelog

## 0.3.1

- New: `PRACTICE_RANGE`, the made-up numbers +1 212 555 0100 to 0199, and `isPracticeNumber`. The practice login of `@mergenpay/sdk` links these and no others.

## 0.3.0

- A number has a second identifier, with the number itself inside: `deriveNumberIdentifier(e164, pepper, keyVersion)`. Real phone numbers are stored under it, now that a contract vouches for them in our place. `identifierForNumber` makes it with `2` as its last argument (`IdentifierVersion`). `deriveIdentifier` is as it was, and stays right for made-up numbers and for an attester of your own.
- A record can say who vouches for it: `RecordView.attester`.

## 0.2.3

No change. The five packages always have the same version.

## 0.2.2

No change. The five packages always have the same version.

## 0.2.1

- The Spanish name of 🥐 is "croissant".
- The comments on the published test keys name the texts that the keys were really made from, and a test works both keys out from them.
- The README says that the package is ES modules only.

## 0.2.0

The first version on npm.

- Three pictures that stand for a person (`picturesOf`, `pictures.json`), from the mark that the directory draws.
- Records carry `mark` and `markSince`.

What came before is in the [changelog of the project](https://github.com/mericcintosun/mergen/blob/main/CHANGELOG.md).
