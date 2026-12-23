# Cases of Project Wycheproof

`cases.bin` holds signatures that a careless check gets wrong: padding that is too short or hides
something, a digest that is written in another way, another hash, a signature as large as the key.
`../test.rs` goes through all of them.

They come from `testvectors_v1/rsa_signature_2048_sha256_test.json` in
[C2SP/wycheproof](https://github.com/C2SP/wycheproof), fetched on 23 December 2026 (211,075 bytes,
SHA-256 `94a917b01ff50fb874cfc05bf29b4af44868d944a6558201cf18380da93fb393`). They are under the Apache
License 2.0, which is in `LICENSE`. This is what is different here:

- Only the cases with the exponent 65537 are here, 1 to 257. They share one key. Cases 258 and 259
  have keys with the exponent 3, which the contract does not know.
- The file starts with the modulus (256 bytes). Then come the cases in their order: one byte for the
  verdict (1 for valid), one for the length of the message, the message, and the signature in 256
  bytes.
- Case 8 is "acceptable" there: a `NULL` is missing in the padding, as in the signatures of some old
  programs. The contract refuses it, so here it is not valid.
- The signatures of cases 242 and 247 are shorter there: 6 bytes and none. Here they are numbers of
  256 bytes with zeros in front. The contract does not even take a shorter one, and `../../test.rs`
  has a test for that.

To make it again, with the JSON file at hand:

```sh
node scripts/telegram-fixtures.mjs wycheproof <rsa_signature_2048_sha256_test.json>
```
