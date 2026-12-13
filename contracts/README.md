# contracts: the directory and the pay contract

Two Soroban contracts in one Cargo workspace (Rust, `soroban-sdk` 30.0.0).

- **Directory** ([directory/src/lib.rs](directory/src/lib.rs), crate `mergen-directory`): one public record per identifier and attester. A record says: according to this attester, the phone number behind this identifier belongs to this Stellar address.
- **Pay** ([pay/src/lib.rs](pay/src/lib.rs), crate `mergen-pay`): pays the owner of a record, and checks the record again inside the same transaction.

Both are deployed on Stellar testnet. They are not audited, and they have never been on mainnet.

Neither contract ever sees a phone number. Neither holds money. The directory has no function that lists records or finds a number from an address.

## On Stellar testnet

The addresses are in [testnet.json](testnet.json), written by `pnpm chain:deploy` on 2026-12-11.

| Contract  | Address                                                                                                                                                                 | SHA-256 of the deployed code                                       |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Directory | [`CAOHNW4D7H36G5TFE5MUPT6TCYIO3C5KBFSZKG677ZAAIRQVMHHL25GU`](https://stellar.expert/explorer/testnet/contract/CAOHNW4D7H36G5TFE5MUPT6TCYIO3C5KBFSZKG677ZAAIRQVMHHL25GU) | `a05f2eedf403a4306ae05d7f11a7f19ea0977c84fd363573634ba7a79fc4c992` |
| Pay       | [`CAJZL6KBSFZLSIJXBK2YFE4NX5CSWBKGDYRHXYZYG4DBEYDZAGMVVO3U`](https://stellar.expert/explorer/testnet/contract/CAJZL6KBSFZLSIJXBK2YFE4NX5CSWBKGDYRHXYZYG4DBEYDZAGMVVO3U) | `0b06d64d3b576486910aba87163316b65d9f6f079e371772565b6fce7dc9b532` |

- The directory was created with **no admin**. `upgrade` fails with `NoAdmin`, so nobody can replace the code at that address.
- The directory's lookup key is the published test key of `@mergen/core`, with key version 0.
- The pay contract was created for that directory and for the network's own XLM contract, `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`. It has no admin, and neither value can change.

### Check that the deployed code is this source

```sh
pnpm chain:verify
```

`pnpm chain:verify` runs [scripts/chain-verify.mjs](../scripts/chain-verify.mjs). It builds both contracts from this checkout, downloads the code that Stellar testnet holds for each one, and compares the SHA-256 of the two. It only reads: it uses no key and no account, and pays no fee.

The build needs Rust 1.96.0 with the `wasm32v1-none` target, and the Stellar CLI. Without them the script compares with the last local build, if there is one, and says so.

```text
Building both contracts from this checkout…

directory  CAOHNW4D7H36G5TFE5MUPT6TCYIO3C5KBFSZKG677ZAAIRQVMHHL25GU
  https://stellar.expert/explorer/testnet/contract/CAOHNW4D7H36G5TFE5MUPT6TCYIO3C5KBFSZKG677ZAAIRQVMHHL25GU
  on Stellar testnet  a05f2eedf403a4306ae05d7f11a7f19ea0977c84fd363573634ba7a79fc4c992
  built here          a05f2eedf403a4306ae05d7f11a7f19ea0977c84fd363573634ba7a79fc4c992  same

pay  CAJZL6KBSFZLSIJXBK2YFE4NX5CSWBKGDYRHXYZYG4DBEYDZAGMVVO3U
  https://stellar.expert/explorer/testnet/contract/CAJZL6KBSFZLSIJXBK2YFE4NX5CSWBKGDYRHXYZYG4DBEYDZAGMVVO3U
  on Stellar testnet  0b06d64d3b576486910aba87163316b65d9f6f079e371772565b6fce7dc9b532
  built here          0b06d64d3b576486910aba87163316b65d9f6f079e371772565b6fce7dc9b532  same

Both contracts on Stellar testnet are byte for byte what this checkout builds.
```

| Exit code | Meaning                                                                                       |
| --------- | --------------------------------------------------------------------------------------------- |
| 0         | Both contracts match                                                                          |
| 1         | One differs, the contracts did not build, or testnet did not return the code                  |
| 2         | Nothing was built here to compare with. The script still prints the hashes that testnet holds |

This result was reproduced on 2026-12-13 on two platforms with Stellar CLI 30.0.1: macOS on Apple silicon (two folders, each built from scratch) and Linux on GitHub Actions (`ubuntu-latest`). Both gave the SHA-256 values in the table above. Other versions of the toolchain have not been tried and may produce different bytes.

## The directory contract

### A record

```rust
pub struct Record {
    pub owner: Address,         // the address that receives payments (G or C)
    pub muxed_id: Option<u64>,  // optional; a payer sends to (owner, muxed_id)
    pub discoverable: bool,     // the owner agreed to be found through name lookups
    pub verified_at: u64,       // ledger time of the latest register, set by the contract
    pub owner_since: u64,       // ledger time this owner first registered this identifier here
    pub expires_at: u64,        // the record is valid while the ledger time is before this
    pub key_version: u32,       // version of the lookup key, set by the contract
}
```

Records are stored under the pair (identifier, attester). An identifier is 32 bytes, derived from a number as [packages/core](../packages/core/README.md#how-an-identifier-is-derived) describes. An attester is any address: the contract keeps no list of them. A reader decides which attesters it trusts by naming them in `resolve`.

### Functions

| Function                                                                                         | Who may call                   | What it does                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------ | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `__constructor(admin: Option<Address>, lookup_key: BytesN<192>, key_version: u32)`               | The deployer, once             | Stores the admin (or none), the lookup key and its version. Rejects a key that is not a valid G2 point.                                                             |
| `register(attester, identifier, owner, muxed_id, discoverable, expires_at, issued_at) -> Record` | The attester **and** the owner | Creates or renews the record. Both addresses must authorize the call.                                                                                               |
| `revoke(caller, attester, identifier)`                                                           | The owner or the attester      | Deletes the record. Nothing is left behind, so the identifier can be registered again.                                                                              |
| `resolve(identifier, attesters: Vec<Address>, max_age: u64) -> Resolved`                         | Anyone                         | Returns the record of the first listed attester that has a usable one, with that attester's address. `max_age` is in seconds since `verified_at`; 0 means no limit. |
| `get(identifier, attester) -> Option<Record>`                                                    | Anyone                         | The stored record as it is, expired or not.                                                                                                                         |
| `lookup_key() -> BytesN<192>`, `key_version() -> u32`                                            | Anyone                         | The lookup service's public key (BLS12-381 G2, uncompressed) and its version.                                                                                       |
| `extend(attester, identifier)`                                                                   | Anyone                         | Extends the storage lifetime of a record that has not expired. It does not change `expires_at`.                                                                     |
| `keepalive()`                                                                                    | Anyone                         | Extends the storage lifetime of the contract itself. The caller pays the rent.                                                                                      |
| `upgrade(new_wasm_hash)`                                                                         | The admin                      | Replaces the code. Fails with `NoAdmin` when the contract was created without one.                                                                                  |

The rules `register` enforces:

- The owner and the attester must be different addresses (`SelfAttestation`).
- `issued_at` may be at most 60 seconds ahead of the ledger clock (`IssuedInFuture`) and at most 5 minutes old (`StaleIssuedAt`).
- `expires_at` must be in the future and at most 180 days away (`InvalidExpiry`).
- While a record is live, only its own owner can register it again, which renews it and keeps `owner_since`. Another owner gets `RecordTaken`.
- After a record has expired or been revoked, a new owner can register it, and `owner_since` starts again.

The rules `resolve` enforces:

- The list must hold 1 to 8 attesters (`BadAttesterList`). Attesters that are not listed are ignored.
- A record is usable when it has not expired and is not older than `max_age`.
- If two listed attesters hold usable records that point to different recipients (another owner or another `muxed_id`), the answer is `Conflict`.
- `Expired` means records exist but none is usable. `NotFound` means no listed attester has a record.

### Error codes

| Code | Name               | Meaning                                                                   |
| ---- | ------------------ | ------------------------------------------------------------------------- |
| 100  | `NotFound`         | No listed attester holds a record for this identifier                     |
| 101  | `Expired`          | Records exist, but every one is past `expires_at` or older than `max_age` |
| 102  | `Conflict`         | Listed attesters hold live records that point to different recipients     |
| 103  | `BadAttesterList`  | The attester list is empty or longer than 8                               |
| 104  | `InvalidExpiry`    | `expires_at` is not in the future, or is more than 180 days away          |
| 105  | `StaleIssuedAt`    | `issued_at` is more than 5 minutes old                                    |
| 106  | `IssuedInFuture`   | `issued_at` is more than 60 seconds ahead of the ledger clock             |
| 107  | `NotAuthorized`    | The caller is neither the record's owner nor its attester                 |
| 108  | `RecordTaken`      | A live record of this attester already points to another owner            |
| 109  | `InvalidLookupKey` | The constructor's lookup key is not a valid G2 point                      |
| 110  | `NoAdmin`          | The contract was created without an admin, so it cannot be upgraded       |
| 111  | `SelfAttestation`  | An attester cannot register itself as the owner                           |

### Events

`Registered { identifier, attester, owner }` and `Revoked { identifier, attester, by }`. The identifier and the attester are topics. Events carry the identifier and addresses only.

## The pay contract

| Function                                                                                             | Who may call       | What it does                                                               |
| ---------------------------------------------------------------------------------------------------- | ------------------ | -------------------------------------------------------------------------- |
| `__constructor(directory: Address, native: Address)`                                                 | The deployer, once | Stores the directory to read and the XLM contract. There is no admin.      |
| `pay(from, identifier, attesters, max_age, token, amount: i128, to: MuxedAddress, accept_new: bool)` | The payer (`from`) | Pays `amount` stroops of XLM to the owner of the record, after the checks. |
| `directory() -> Address`, `native() -> Address`                                                      | Anyone             | The two stored addresses                                                   |
| `keepalive()`                                                                                        | Anyone             | Extends the storage lifetime of the contract itself                        |

`pay` runs these checks in order, and moves nothing if one fails:

1. `token` must be the XLM contract the pay contract was created for (`WrongToken`).
2. `amount` must be greater than zero (`InvalidAmount`).
3. `from` must authorize the call.
4. It calls `resolve` on the directory. `NotFound`, `Expired`, `Conflict` and `BadAttesterList` come back with the directory's own codes.
5. `to`, the recipient the payer confirmed, must still be the record's owner with the same `muxed_id` (`RecipientMismatch`).
6. If `owner_since` is less than 7 days ago, `accept_new` must be true (`NewOwnerNotAccepted`).

Then it transfers XLM straight from `from` to `to` and emits `Paid { identifier, from, to, attester }`. The contract never holds a balance.

This is why a payment signed before an unlink fails after it: step 4 runs when the transaction runs, not when it was signed. `pnpm chain:proof` shows it on testnet, and the root README lists [a recorded run](../README.md#a-recorded-run-of-the-proof).

| Code       | Name                  | Meaning                                                                |
| ---------- | --------------------- | ---------------------------------------------------------------------- |
| 100 to 103 | (the directory's)     | The directory's `resolve` errors, passed through with the same numbers |
| 120        | `WrongToken`          | `token` is not the XLM contract this pay contract was created for      |
| 121        | `InvalidAmount`       | `amount` is zero or negative                                           |
| 122        | `RecipientMismatch`   | The record no longer points to `to`                                    |
| 123        | `NewOwnerNotAccepted` | The owner changed less than 7 days ago and `accept_new` is false       |
| 124        | `DirectoryFailed`     | The directory call failed in a way this contract does not recognise    |

The web app does not call `pay` yet. Its payments are classic XLM payments, sent to the address a lookup returned a moment earlier.

## Storage lifetime

Contract storage on Stellar is rented. An entry whose lifetime runs out is archived by the network, and someone has to restore it before it can be used again.

- **A record** gets about 180 days of storage from each `register`. Anyone can add more with `extend` while the record has not expired.
- **The contracts themselves** (the instance and the code) are extended only by `keepalive()`. No other function extends them.

```sh
pnpm chain:keepalive
```

`pnpm chain:keepalive` runs [scripts/chain-keepalive.mjs](../scripts/chain-keepalive.mjs). It calls `keepalive()` on both contracts from a throwaway account that Friendbot funds, so it needs no key of this project and anyone can run it. For each contract it prints the date and ledger the contract was stored until before and after the call, and a link to the transaction. `keepalive()` extends the lifetime to the longest the network allows.

It was last run on 2026-12-13. Both contracts are now stored until about 2027-06-11: the directory until ledger 9344328 ([transaction](https://stellar.expert/explorer/testnet/tx/eb480e9599bba226387699aace615cc84b7de2eb7ba45a3a5396a4389f6b1269)) and the pay contract until ledger 9344329 ([transaction](https://stellar.expert/explorer/testnet/tx/fd377ac778b8b1521e0e697aca3060227a7eeb7a9cbd0b32a1805c9e57ebfdbe)). Before that run they were stored until 2026-12-18. The date is an estimate from the pace of the network, about one ledger in five seconds.

## Build and test

```sh
cd contracts
cargo test                                               # 36 tests for the directory, 14 for the pay contract
cargo fmt --all -- --check
cargo clippy --all-targets --locked -- -D warnings
stellar contract build                                   # the wasm files, in target/wasm32v1-none/release
```

The toolchain is pinned in [rust-toolchain.toml](rust-toolchain.toml): Rust 1.96.0 with the `wasm32v1-none` target. CI runs the same four commands.

The wasm build goes through the Stellar CLI (30.0.0 or later): `soroban-sdk` 30 refuses a plain `cargo build` for the wasm target. `pnpm contracts:build` runs the same `stellar contract build` from the repository root. That is the build `pnpm chain:deploy` deploys and `pnpm chain:verify` compares with.

The tests run in the Soroban test environment, with no network. For the directory they cover the constructor's key checks, the two authorizations of `register`, the time rules, renewal and takeover, `revoke` by the owner, the attester and a stranger, every `resolve` outcome, `extend` and `upgrade`. For the pay contract they cover the direct transfer, the payer's authorization, the token and amount checks, a revoke or a move between signing and paying, the pinned recipient, muxed recipients and the 7-day rule.

`pnpm chain:deploy` deploys both contracts to testnet with throwaway keys and rewrites `testnet.json`. Run it only when the contracts change.
