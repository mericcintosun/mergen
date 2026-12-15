# contracts: the directory and the pay contract

Two Soroban contracts in one Cargo workspace (Rust, `soroban-sdk` 30.0.0).

- **Directory** ([directory/src/lib.rs](directory/src/lib.rs), crate `mergen-directory`): one public record per identifier and attester. A record says: according to this attester, the phone number behind this identifier belongs to this Stellar address.
- **Pay** ([pay/src/lib.rs](pay/src/lib.rs), crate `mergen-pay`): pays the owner of a record, and checks the record again inside the same transaction. It can also register a number and open the owner's trustline for a dollar token in one approval.

Both are deployed on Stellar testnet. They are not audited.

Neither contract ever sees a phone number. Neither holds money. The directory has no function that lists records or finds a number from an address.

## On Stellar testnet

The addresses are in [testnet.json](testnet.json), written by `pnpm chain:deploy` on 2026-12-14. The first version of the contracts, deployed on 2026-12-11, stays on testnet and is no longer used.

| Contract  | Address                                                                                                                                                                 | SHA-256 of the deployed code                                       |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Directory | [`CCGRXVOIROKMTYUKYB36DX4LJCLNAZWRT7PAONT3PS2DLUBM5QVK6UAT`](https://stellar.expert/explorer/testnet/contract/CCGRXVOIROKMTYUKYB36DX4LJCLNAZWRT7PAONT3PS2DLUBM5QVK6UAT) | `850aa581c944e50291b72d33a1a7acf357389b2b02d1f2e15fde4a1d9cddfaa5` |
| Pay       | [`CC4ZT63HEH2WRK4R4W5OEB3DVGDKUQZTTABGFNSUXAOMLJKABHODLBZE`](https://stellar.expert/explorer/testnet/contract/CC4ZT63HEH2WRK4R4W5OEB3DVGDKUQZTTABGFNSUXAOMLJKABHODLBZE) | `c73515204cb6766cca5a24abd8acc3b338d781d31ba1c20ff9d2fbd16e059b55` |

- The directory was created with **no admin**. `upgrade` fails with `NoAdmin`, so nobody can replace the code at that address.
- The directory's lookup key is the published test key of `@mergen/core`, with key version 0.
- The pay contract was created for that directory and for two assets. It has no admin, and none of these values can change:
  - XLM, through the network's own contract `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`;
  - USDC, Circle's test dollar on testnet, through the contract of that asset, `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`. Its issuer is `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`, and anyone can get some at https://faucet.circle.com.

### Check that the deployed code is this source

```sh
pnpm chain:verify
```

`pnpm chain:verify` runs [scripts/chain-verify.mjs](../scripts/chain-verify.mjs). It builds both contracts from this checkout, downloads the code that Stellar testnet holds for each one, and compares the SHA-256 of the two. It only reads: it uses no key and no account, and pays no fee.

The build needs Rust 1.96.0 with the `wasm32v1-none` target, and the Stellar CLI. Without them the script compares with the last local build, if there is one, and says so.

```text
Building both contracts from this checkout…

directory  CCGRXVOIROKMTYUKYB36DX4LJCLNAZWRT7PAONT3PS2DLUBM5QVK6UAT  (Stellar testnet)
  https://stellar.expert/explorer/testnet/contract/CCGRXVOIROKMTYUKYB36DX4LJCLNAZWRT7PAONT3PS2DLUBM5QVK6UAT
  on Stellar          850aa581c944e50291b72d33a1a7acf357389b2b02d1f2e15fde4a1d9cddfaa5
  built here          850aa581c944e50291b72d33a1a7acf357389b2b02d1f2e15fde4a1d9cddfaa5  same

pay  CC4ZT63HEH2WRK4R4W5OEB3DVGDKUQZTTABGFNSUXAOMLJKABHODLBZE  (Stellar testnet)
  https://stellar.expert/explorer/testnet/contract/CC4ZT63HEH2WRK4R4W5OEB3DVGDKUQZTTABGFNSUXAOMLJKABHODLBZE
  on Stellar          c73515204cb6766cca5a24abd8acc3b338d781d31ba1c20ff9d2fbd16e059b55
  built here          c73515204cb6766cca5a24abd8acc3b338d781d31ba1c20ff9d2fbd16e059b55  same

Both contracts on Stellar testnet are byte for byte what this checkout builds.
```

| Exit code | Meaning                                                                                       |
| --------- | --------------------------------------------------------------------------------------------- |
| 0         | Both contracts match                                                                          |
| 1         | One differs, the contracts did not build, or testnet did not return the code                  |
| 2         | Nothing was built here to compare with. The script still prints the hashes that testnet holds |

This result was reproduced on 2026-12-14 on two platforms with Stellar CLI 30.0.1: macOS on Apple silicon (two folders, each built from scratch) and Linux on GitHub Actions (`ubuntu-latest`). Both gave the SHA-256 values in the table above. Other versions of the toolchain have not been tried and may produce different bytes.

## The directory contract

### A record

```rust
pub struct Record {
    pub owner: Address,         // the address that receives payments (G or C)
    pub muxed_id: Option<u64>,  // optional; a payer sends to (owner, muxed_id)
    pub discoverable: bool,     // the owner agreed to be found through name lookups
    pub verified_at: u64,       // ledger time of the latest register, set by the contract
    pub owner_since: u64,       // ledger time this recipient first registered this identifier here
    pub expires_at: u64,        // the record is valid while the ledger time is before this
    pub key_version: u32,       // version of the lookup key, set by the contract
}
```

Records are stored under the pair (identifier, attester). An identifier is 32 bytes, derived from a number as [packages/core](../packages/core/README.md#how-an-identifier-is-derived) describes. An attester is any address: the contract keeps no list of them. A reader decides which attesters it trusts by naming them in `resolve`.

### Functions

| Function                                                                                         | Who may call                   | What it does                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------ | ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `__constructor(admin: Option<Address>, lookup_key: BytesN<192>, key_version: u32)`               | The deployer, once             | Stores the admin (or none), the lookup key and its version. Rejects a key that is not a valid G2 point.                                                                             |
| `register(attester, identifier, owner, muxed_id, discoverable, expires_at, issued_at) -> Record` | The attester **and** the owner | Creates or renews the record. Both addresses must authorize the call.                                                                                                               |
| `revoke(caller, attester, identifier)`                                                           | The owner or the attester      | Deletes the record. The owner's own revoke leaves nothing behind. After the attester's, the number stays [reserved for its owner](#when-the-attester-deletes-a-record) for a while. |
| `resolve(identifier, attesters: Vec<Address>, max_age: u64) -> Resolved`                         | Anyone                         | Returns the record of the first listed attester that has a usable one, with that attester's address. `max_age` is in seconds since `verified_at`; 0 means no limit.                 |
| `get(identifier, attester) -> Option<Record>`                                                    | Anyone                         | The stored record as it is, expired or not.                                                                                                                                         |
| `hold(identifier, attester) -> Option<Hold>`                                                     | Anyone                         | Who the number is reserved for and until when, or nothing when it is not reserved.                                                                                                  |
| `lookup_key() -> BytesN<192>`, `key_version() -> u32`                                            | Anyone                         | The lookup service's public key (BLS12-381 G2, uncompressed) and its version.                                                                                                       |
| `extend(attester, identifier)`                                                                   | Anyone                         | Extends the storage lifetime of a record that has not expired. It does not change `expires_at`.                                                                                     |
| `keepalive()`                                                                                    | Anyone                         | Extends the storage lifetime of the contract itself. The caller pays the rent.                                                                                                      |
| `upgrade(new_wasm_hash)`                                                                         | The admin                      | Replaces the code. Fails with `NoAdmin` when the contract was created without one.                                                                                                  |

The rules `register` enforces:

- The owner and the attester must be different addresses (`SelfAttestation`).
- `issued_at` may be at most 60 seconds ahead of the ledger clock (`IssuedInFuture`) and at most 5 minutes old (`StaleIssuedAt`).
- `expires_at` must be in the future and at most 180 days away (`InvalidExpiry`).
- While a record is live, only its own owner can register it again. Another owner gets `RecordTaken`.
- A renewal for the same recipient (the same owner and the same `muxed_id`) keeps `owner_since`. Another customer inside the same account is a new recipient, so the date starts again.
- While a number is reserved, only the owner it is reserved for can register it. Another owner gets `OnHold`.
- When a record has expired, or its owner has revoked it, another owner can register the number, and `owner_since` starts again.

The rules `resolve` enforces:

- The list must hold 1 to 8 attesters (`BadAttesterList`). Attesters that are not listed are ignored.
- A record is usable when it has not expired and is not older than `max_age`.
- If two listed attesters hold usable records that point to different recipients (another owner or another `muxed_id`), the answer is `Conflict`.
- `Expired` means records exist but none is usable. `NotFound` means no listed attester has a record.

### When the attester deletes a record

An attester can delete a record it vouched for, for example when the owner lost the wallet. It is also the first thing somebody with a stolen attester key would try: delete the record, then register the number for themselves. So when the attester deletes a live record, the directory reserves the number for the owner it had.

```rust
pub struct Hold {
    pub owner: Address,         // the owner of the deleted record
    pub muxed_id: Option<u64>,  // its muxed id
    pub owner_since: u64,       // its date
    pub until: u64,             // ledger time at which the reservation ends
}
```

- The reservation lasts as long as that owner had the number, and at most 7 days. A link that existed for an hour reserves the number for an hour, so a wrong link that is removed quickly does not block the real owner for long.
- If the owner comes back with the same `muxed_id`, the new record carries the old `owner_since`. Payers do not see a new owner, and a second delete reserves the number for at least as long as the first.
- The owner can end the reservation early by calling `revoke` too. Nobody else can, the attester included.
- The owner's own `revoke` reserves nothing. Neither does deleting a record that has expired.

What this does not do:

- It does not keep the number online. The record is gone at once, and the owner needs a new voucher from the attester to come back.
- It does not last. The days are there to notice the deletion and to replace a stolen key. When the reservation ends, another owner can register the number.
- It does not protect a number that nobody has linked, or one whose record has expired. Whoever holds the attester's key can register those for themselves. A payer can see only that `owner_since` is recent.

### Error codes

| Code | Name               | Meaning                                                                           |
| ---- | ------------------ | --------------------------------------------------------------------------------- |
| 100  | `NotFound`         | No listed attester holds a record for this identifier                             |
| 101  | `Expired`          | Records exist, but every one is past `expires_at` or older than `max_age`         |
| 102  | `Conflict`         | Listed attesters hold live records that point to different recipients             |
| 103  | `BadAttesterList`  | The attester list is empty or longer than 8                                       |
| 104  | `InvalidExpiry`    | `expires_at` is not in the future, or is more than 180 days away                  |
| 105  | `StaleIssuedAt`    | `issued_at` is more than 5 minutes old                                            |
| 106  | `IssuedInFuture`   | `issued_at` is more than 60 seconds ahead of the ledger clock                     |
| 107  | `NotAuthorized`    | The caller is neither the record's owner nor its attester                         |
| 108  | `RecordTaken`      | A live record of this attester already points to another owner                    |
| 109  | `InvalidLookupKey` | The constructor's lookup key is not a valid G2 point                              |
| 110  | `NoAdmin`          | The contract was created without an admin, so it cannot be upgraded               |
| 111  | `SelfAttestation`  | An attester cannot register itself as the owner                                   |
| 112  | `OnHold`           | The attester took this number offline, and it is still reserved for another owner |

### Events

`Registered { identifier, attester, owner }` and `Revoked { identifier, attester, by }`. The identifier and the attester are topics. Events carry the identifier and addresses only.

`by` is the address that called `revoke`. When it is the attester, `hold` says whether the number is reserved. When an owner ends a reservation, that is a `Revoked` by the owner too.

## The pay contract

| Function                                                                                                                   | Who may call                   | What it does                                                                                                                                         |
| -------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `__constructor(directory: Address, tokens: Vec<Address>)`                                                                  | The deployer, once             | Stores the directory to use and the 1 to 4 different Stellar Asset Contracts it pays in (`BadTokenList`). There is no admin, and neither can change. |
| `pay(from, identifier, attesters, max_age, token, amount: i128, to: MuxedAddress, accept_new: bool, note: Option<String>)` | The payer (`from`)             | Pays `amount` of `token`, in its smallest unit, to the owner of the record, after the checks.                                                        |
| `link(attester, identifier, owner, muxed_id, discoverable, expires_at, issued_at, lines: Vec<Address>)`                    | The attester **and** the owner | Registers the number in the directory and opens the owner's trustline for each token in `lines`.                                                     |
| `directory() -> Address`, `tokens() -> Vec<Address>`                                                                       | Anyone                         | The stored addresses                                                                                                                                 |
| `keepalive()`                                                                                                              | Anyone                         | Extends the storage lifetime of the contract itself                                                                                                  |

### `pay`

`pay` runs these checks in order, and moves nothing if one fails:

1. `token` must be one of the tokens the pay contract was created for (`WrongToken`).
2. `amount` must be greater than zero (`InvalidAmount`).
3. `note`, if there is one, may be up to 64 bytes long (`NoteTooLong`).
4. `from` must authorize the call.
5. It calls `resolve` on the directory. `NotFound`, `Expired`, `Conflict` and `BadAttesterList` come back with the directory's own codes.
6. `to`, the recipient the payer confirmed, must still be the record's owner with the same `muxed_id` (`RecipientMismatch`).
7. If `owner_since` is less than 7 days ago, `accept_new` must be true (`NewOwnerNotAccepted`).

Then it transfers the token straight from `from` to `to` and emits `Paid { identifier, from, to, attester, token, amount }`. The first three are topics. The contract never holds a balance.

The payer signs once. That signature covers every argument above and the one transfer under it. The note is one of the arguments, so it is as public as the rest of the transaction. The contract checks only its length and does not repeat it in the event.

This is why a payment signed before an unlink fails after it: step 5 runs when the transaction runs, not when it was signed. `pnpm chain:proof` shows it on testnet, and the root README lists [a recorded run](../README.md#a-recorded-run-of-the-proof).

### `link`

`link` calls `register` with its first seven arguments and then `trust` on each token in `lines`. Without a trustline a classic account can receive XLM, but not a dollar token.

- The owner signs once, for `link` and the calls under it. The attester signs for the `register` call alone, so the same voucher works for `link` and for a direct `register`.
- Each token in `lines` must be one the pay contract was created for (`WrongToken`).
- A trustline locks 0.5 XLM of the owner's own balance. Opening one that exists does nothing, and so does opening one for an owner that is a contract.
- XLM needs no trustline. Naming the XLM contract in `lines` fails, so leave it out.
- If any part fails, nothing is kept: no record and no trustline.

### Error codes of the pay contract

| Code       | Name                  | Meaning                                                                     |
| ---------- | --------------------- | --------------------------------------------------------------------------- |
| 100 to 112 | (the directory's)     | The errors of `resolve` and `register`, with the same numbers               |
| 120        | `WrongToken`          | The token is not one this pay contract was created for                      |
| 121        | `InvalidAmount`       | `amount` is zero or negative                                                |
| 122        | `RecipientMismatch`   | The record no longer points to `to`                                         |
| 123        | `NewOwnerNotAccepted` | The owner changed less than 7 days ago and `accept_new` is false            |
| 125        | `NoteTooLong`         | The note is longer than 64 bytes                                            |
| 126        | `BadTokenList`        | The constructor's token list is empty, longer than 4 or names a token twice |

When the token itself refuses, its own number comes back. The ones to expect are 2 (a trustline for XLM), 10 (the payer's balance is too small), 13 (the recipient has no trustline for this token) and 14 (the owner cannot afford the 0.5 XLM for a new one).

The web app uses both: it links a number with `link`, so the number can be paid in dollars from the start, and every payment it makes is a call to `pay`.

## Storage lifetime

Contract storage on Stellar is rented. An entry whose lifetime runs out is archived by the network, and someone has to restore it before it can be used again.

- **A record** gets about 180 days of storage from each `register`. Anyone can add more with `extend` while the record has not expired.
- **A reservation** gets about 30 days and then disappears by itself. It counts for 7 days at most. The room in between is there because storage is measured in ledgers, not in days: it still lasts if the network closes ledgers four times as fast.
- **The contracts themselves** (the instance and the code) are extended only by `keepalive()`. No other function extends them.

```sh
pnpm chain:keepalive
```

`pnpm chain:keepalive` runs [scripts/chain-keepalive.mjs](../scripts/chain-keepalive.mjs). It calls `keepalive()` on both contracts from a throwaway account that Friendbot funds, so it needs no key of this project and anyone can run it. For each contract it prints the date and ledger the contract was stored until before and after the call, and a link to the transaction. `keepalive()` extends the lifetime to the longest the network allows.

It was last run on 2026-12-14. Both contracts are now stored until about 2027-06-12: the directory until ledger 9360259 ([transaction](https://stellar.expert/explorer/testnet/tx/e8f89d4caacf36a6d45c65dd0b432b2b15a81dcf5623e51499a7ef02541b983a)) and the pay contract until ledger 9360260 ([transaction](https://stellar.expert/explorer/testnet/tx/bb801c04ac745242e1a47f668e137dc5c7999f91a28284b18d291a1f49b344ef)). Before that run they were stored until 2026-12-21. The date is an estimate from the pace of the network, about one ledger in five seconds.

## Build and test

```sh
cd contracts
cargo test                                               # 49 tests for the directory, 34 for the pay contract
cargo fmt --all -- --check
cargo clippy --all-targets --locked -- -D warnings
stellar contract build                                   # the wasm files, in target/wasm32v1-none/release
```

The toolchain is pinned in [rust-toolchain.toml](rust-toolchain.toml): Rust 1.96.0 with the `wasm32v1-none` target. CI runs the same four commands.

The wasm build goes through the Stellar CLI (30.0.0 or later): `soroban-sdk` 30 refuses a plain `cargo build` for the wasm target. `pnpm contracts:build` runs the same `stellar contract build` from the repository root. That is the build `pnpm chain:deploy` deploys and `pnpm chain:verify` compares with.

The tests run in the Soroban test environment, with no network.

- **Directory** ([directory/src/test.rs](directory/src/test.rs)): the constructor's key checks, the two authorizations of `register`, the time rules, renewal and takeover, `revoke` by the owner, the attester and a stranger, every rule of a reservation, every `resolve` outcome, `extend` and `upgrade`. One test takes a thousand random steps on one number and checks each against the rules, written down a second time.
- **Pay** ([pay/src/test.rs](pay/src/test.rs)): the direct transfer in each token, the payer's authorization, the token, amount and note checks, a revoke or a move between signing and paying, the pinned recipient, muxed recipients, the 7-day rule and the constructor's token list.
- **Real signatures** ([pay/src/test_signed.rs](pay/src/test_signed.rs)): `register`, `link`, `revoke` and `pay` as wallets call them, with classic accounts, ed25519 keys, the network's XLM contract and a dollar token that needs a trustline. The test environment checks every signature. A signature on other arguments, somebody else's signature and one that was used before are all refused, and nothing is kept.

`pnpm chain:deploy` deploys both contracts to testnet with throwaway keys and rewrites `testnet.json`. Run it only when the contracts change.
