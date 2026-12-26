# contracts: the directory, payments, permissions and real numbers

Mergen's contracts on Stellar (Rust, `soroban-sdk` 30.0.0), in one Cargo workspace.

| Folder                                             | What it is                                                                                                                                                       |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [directory](directory/src/lib.rs)                  | Who has a number. One public record per identifier and attester: according to this attester, the number behind this identifier belongs to this Stellar address   |
| [pay](pay/src/lib.rs)                              | Pays the owner of a record and reads the record again inside the payment. It can also check the exchange rate, link a number and move one                        |
| [mandate](mandate/src/lib.rs)                      | Payments for later: standing orders, and budgets for an assistant. They are for a person, and follow that person to another wallet                               |
| [telegram-attester](telegram-attester/src/lib.rs)  | Vouches for [real numbers](#the-contract-for-real-numbers): it checks what Telegram has signed and a proof that the person's device made. Nobody has a key to it |
| [examples/one-per-number](examples/one-per-number) | A small contract of an outside developer: one gift for each phone number                                                                                         |
| [interface](interface/src/lib.rs)                  | The crate `mergen-interface`: types, error codes and clients, for [a contract of your own](#build-your-own-contract-on-it)                                       |
| [testkit](testkit)                                 | Tests only: classic accounts with real ed25519 signatures                                                                                                        |

No contract ever sees a phone number: an identifier is 32 bytes that do not show it. None of them has an admin, so nobody can replace their code, not even us. The directory has no function that lists records or finds a number from an address. None holds a payer's money: it goes straight from the payer's account to the recipient's. (The example holds the gifts it gives.) They are not audited, and neither is [the checker of the proofs](#what-it-rests-on) in the version that the contract for real numbers uses.

## A person and their mark

A number belongs to a person, and the wallet behind it can change. When somebody first gets a number, the directory draws a **mark** for them, a random 32-bit number. It tells two events apart that look the same from outside:

|                                            | The wallet                              | The mark |
| ------------------------------------------ | --------------------------------------- | -------- |
| She renews her link                        | Stays                                   | Stays    |
| She moves the number to her new wallet     | Changes                                 | Stays    |
| Anybody else gets the number, by any route | Changes, except inside a shared account | Changes  |

Apps show the mark as three small pictures ([`picturesOf`](../packages/core/README.md#the-pictures-of-a-person)), the same three to the payer and to the owner. Contracts compare the whole number: a standing order for the old mark pays nobody else.

- Neither the owner nor the attester can choose a mark. The ledger draws it with its own random numbers. If it came from the wallet's address, a thief could try addresses until one fits.
- The draw is slow on purpose. A dishonest attester could call `register` from a contract of its own, undo it when the mark is wrong, and try again many times in one transaction. Each draw therefore hashes 256 KB of random bytes, about 15 million instructions. That is next to nothing for one link, and a whole ledger has room for fewer than 40 of them. To copy three pictures takes about two million draws, which is days of everything Stellar can do; to copy the whole mark takes years of it.
- Because it is random, a simulation shows another mark than the real transaction. Read the record after linking.
- A mark is no secret and proves no identity. It says only "still the same holder as before".

## On Stellar testnet

Two deployments run the same code. Their addresses are in [deployments/](deployments), written by `pnpm chain:deploy` on 2026-12-18, for real numbers on 2026-12-23, and for the practice login on 2026-12-24.

| Contract       | Sandbox: `pnpm dev`, CI, contributors                                                                                                                                   | Demo: the public site                                                                                                                                                   |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Directory      | [`CCRHZCUZCWW3DNSWSDAWPCJXPYHUSCLWOZCGQP5VVKAUMKMACGWBQA3H`](https://stellar.expert/explorer/testnet/contract/CCRHZCUZCWW3DNSWSDAWPCJXPYHUSCLWOZCGQP5VVKAUMKMACGWBQA3H) | [`CAYS7RJY5DZUD2HOCENVGOPHNY6HNMEA6LQJDJOOPD72XOX4RVOC2ZZP`](https://stellar.expert/explorer/testnet/contract/CAYS7RJY5DZUD2HOCENVGOPHNY6HNMEA6LQJDJOOPD72XOX4RVOC2ZZP) |
| Pay            | [`CCCYDQJAD2ASYR5LDYQJWHFNWIIWAMBNXJCMNBUYUJCTKA2Q73D76ZSX`](https://stellar.expert/explorer/testnet/contract/CCCYDQJAD2ASYR5LDYQJWHFNWIIWAMBNXJCMNBUYUJCTKA2Q73D76ZSX) | [`CC5SE2YCUM22JPMCK6Q26RYWRGCDRXTWGZOUEE2GOIIQFYDYCPMG6SJA`](https://stellar.expert/explorer/testnet/contract/CC5SE2YCUM22JPMCK6Q26RYWRGCDRXTWGZOUEE2GOIIQFYDYCPMG6SJA) |
| Mandate        | [`CB5EKXQSJCD2F3CLCQDZKLVWERCUV2AFY6CFDXMQKDSE2OLGYOPNYJUM`](https://stellar.expert/explorer/testnet/contract/CB5EKXQSJCD2F3CLCQDZKLVWERCUV2AFY6CFDXMQKDSE2OLGYOPNYJUM) | [`CBW7KNQKOINWN42LY53T7Z3ZQF5ARDYPMMOFXCP7LSSXHSZJ55OXRAD6`](https://stellar.expert/explorer/testnet/contract/CBW7KNQKOINWN42LY53T7Z3ZQF5ARDYPMMOFXCP7LSSXHSZJ55OXRAD6) |
| Real numbers   | [`CBMBFHZ23LKCG2OVP4G4DHXOWQ3MYXDJS5ANADNCVX3ITKWOK6G6NPVO`](https://stellar.expert/explorer/testnet/contract/CBMBFHZ23LKCG2OVP4G4DHXOWQ3MYXDJS5ANADNCVX3ITKWOK6G6NPVO) | [`CANRMO3V424M4JO2TXWJSSIQFP7F2DE6IABME7B6S7HM4LJ4SC3KP73Z`](https://stellar.expert/explorer/testnet/contract/CANRMO3V424M4JO2TXWJSSIQFP7F2DE6IABME7B6S7HM4LJ4SC3KP73Z) |
| Practice login | None. Its contract for real numbers goes by the pretend Telegram already                                                                                                | [`CD7MIKHBJF2KURSWNCKZ7A7Z4VNWY5IKUCTJAQWC2VVWN6RK5WKWMJHT`](https://stellar.expert/explorer/testnet/contract/CD7MIKHBJF2KURSWNCKZ7A7Z4VNWY5IKUCTJAQWC2VVWN6RK5WKWMJHT) |
| One per number | [`CDTOVZJZLIRZIQLHX63PVWTHWSXY3ELNCDC7EHME3COHL3MOVUUVQXB5`](https://stellar.expert/explorer/testnet/contract/CDTOVZJZLIRZIQLHX63PVWTHWSXY3ELNCDC7EHME3COHL3MOVUUVQXB5) | [`CCFAR7KDAY6UNHH6QMPK6GTOYW3EOX6LU24P6Z6PUGZ66ZQFJ36VFZVY`](https://stellar.expert/explorer/testnet/contract/CCFAR7KDAY6UNHH6QMPK6GTOYW3EOX6LU24P6Z6PUGZ66ZQFJ36VFZVY) |

They differ in two things. One is the **lookup key** that turns a number into its identifier:

- The sandbox uses the published test key of `@mergenpay/core` (version 0), so anybody can run the whole system. It hides nothing, and only made-up numbers belong in it.
- The demo uses a secret key of its own (version 1). Only its host and its maintainers have it, so nobody else can tell which record belongs to which number.

The other is **whose signature** the contract for real numbers looks for:

- The sandbox's has the key of a [pretend Telegram](../packages/telegram-proof/src/pretend-telegram.ts), which is public on purpose. Anybody can link any number there with it, so a link there says nothing about anybody.
- The demo's has the key of the real Telegram, and takes logins at the bot of the public site only.
- The demo has the same code a second time, with the key of the pretend Telegram. That one is for [the practice login](../docs/ARCHITECTURE.md#the-practice-login). Anybody can have it vouch for any number, so our readers take its word for +1 212 555 0100 to 0199 and for nothing else. A contract cannot see which number an identifier stands for. So never name this one as an attester in a contract of yours.

The rest is the same in both. Nobody can change any of it:

- They pay in XLM, through the network's own contract `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`, and in USDC, Circle's test dollar, through `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`. Anyone can get some at https://faucet.circle.com.
- The price of XLM comes from [Reflector](https://reflector.network)'s feed for crypto assets, `CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63`. One USDC counts as one dollar.

Earlier versions from 2026-12-11, 2026-12-14 and 2026-12-17 are still on testnet and are not used any more. Neither are the first two contracts for real numbers, from earlier on 2026-12-23: they check the proofs of older tools. On the main network only the directory and the pay contract run, since 2026-12-19: see [deployments/mainnet.json](deployments/mainnet.json) and [scripts/mainnet](../scripts/mainnet/README.md).

### Check that the deployed code is this source

```sh
pnpm chain:verify
```

[scripts/chain-verify.mjs](../scripts/chain-verify.mjs) builds the contracts from this checkout, asks Stellar for the code at each address, and compares the SHA-256 of the two. It only reads: it uses no key and no account, and pays no fee.

| Contract       | Size         | SHA-256 of the code                                                |
| -------------- | ------------ | ------------------------------------------------------------------ |
| Directory      | 13,383 bytes | `582088d6b01f2de2c87b625e04c6493b02566905be807fe1fe33009e068a87da` |
| Pay            | 10,961 bytes | `b24f28c6e1a449886ac261e1e9e6ba571ab3f0abbb5998bf8fe3b5c0e32db785` |
| Mandate        | 20,620 bytes | `b4a81034979c7eff43f5aa1280811a8fcb266f995232707e55929457ec674090` |
| Real numbers   | 36,426 bytes | `4172baf31c3e404805d33dc7e7040f173afee42fc50b7c017286660dd683966a` |
| One per number | 3,641 bytes  | `ccfd1afe093f5938c1d04b675e5562ecedfeb2605fa4b40e3c55548039ac8a27` |

The build needs Rust 1.96.0 with the `wasm32v1-none` target, and the Stellar CLI. Without them the script compares with the last local build, if there is one, and says so. A build from scratch in another folder gave the same hashes, with Stellar CLI 30.0.1 on macOS. CI makes the same comparison on a Mac with Apple silicon for every commit, and it has to pass. On Linux, `pay` and `one-per-number` are the same bytes, while `directory`, `mandate` and the one for real numbers have the same size and other bytes, from the same source; the script then says which ones it confirmed. Other versions of the toolchain have not been tried and may produce other bytes.

| Exit code | Meaning                                                                                       |
| --------- | --------------------------------------------------------------------------------------------- |
| 0         | Every contract matches                                                                        |
| 1         | One differs, the contracts did not build, or the network did not return the code              |
| 2         | Nothing was built here to compare with. The script still prints the hashes that Stellar holds |
| 3         | Some match, and the others cannot be compared on this kind of machine, such as Linux          |

## The directory contract

### A record

```rust
pub struct Record {
    pub owner: Address,         // the address that receives payments (G or C)
    pub muxed_id: Option<u64>,  // a customer inside a shared account: pay (owner, muxed_id)
    pub discoverable: bool,     // the owner agreed to be found through name lookups
    pub verified_at: u64,       // when the attester last vouched for it
    pub owner_since: u64,       // since when this wallet has the number
    pub expires_at: u64,        // the record counts until this time
    pub key_version: u32,       // version of the lookup key behind the identifier
    pub mark: u32,              // stands for the person: kept by a move, new for anybody else
    pub mark_since: u64,        // since when this person has the number
}
```

Records are stored under the pair (identifier, attester). An identifier is derived from a number as [packages/core](../packages/core/README.md#how-an-identifier-is-derived) describes. An attester is any address: the contract keeps no list of them. A reader decides which attesters it trusts by naming them in `resolve`. All times are ledger times, in seconds.

### Functions

| Function                                                                                         | Who may call                   | What it does                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------ | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `__constructor(admin: Option<Address>, lookup_key: BytesN<192>, key_version: u32)`               | The deployer, once             | Stores the admin (ours have none), the lookup key and its version. Rejects a key that is not a valid G2 point                                                                    |
| `register(attester, identifier, owner, muxed_id, discoverable, expires_at, issued_at) -> Record` | The attester **and** the owner | Links a number to a wallet, or renews the link                                                                                                                                   |
| `move_to(attester, identifier, new_owner, new_muxed_id) -> Record`                               | The old **and** the new wallet | Moves a live number to another wallet of the same person. The attester takes no part                                                                                             |
| `revoke(caller, attester, identifier)`                                                           | The owner or the attester      | Unlinks a number. The owner's own revoke leaves nothing behind. After the attester's, the number stays [reserved for its owner](#when-the-attester-deletes-a-record) for a while |
| `resolve(identifier, attesters: Vec<Address>, max_age: u64) -> Resolved`                         | Anyone                         | The record of the first listed attester that has a usable one, with that attester's address. `max_age` is in seconds since `verified_at`; 0 means no limit                       |
| `get(identifier, attester) -> Option<Record>`                                                    | Anyone                         | The stored record as it is, ended or not                                                                                                                                         |
| `hold(identifier, attester) -> Option<Hold>`                                                     | Anyone                         | Who the number is reserved for and until when                                                                                                                                    |
| `lookup_key() -> BytesN<192>`, `key_version() -> u32`                                            | Anyone                         | The lookup service's public key (BLS12-381 G2, uncompressed) and its version                                                                                                     |
| `extend(attester, identifier)`, `keepalive()`                                                    | Anyone                         | [Pay for storage](#storage-lifetime): of one record, or of the contract itself                                                                                                   |
| `upgrade(new_wasm_hash)`                                                                         | The admin                      | Replaces the code. Fails with `NoAdmin` in our deployments                                                                                                                       |

The rules of `register`:

- The owner and the attester must be different addresses (`SelfAttestation`).
- `issued_at` may be at most 60 seconds ahead of the ledger clock (`IssuedInFuture`) and at most 5 minutes old (`StaleIssuedAt`). `expires_at` must be in the future and at most 180 days away (`InvalidExpiry`).
- While a record is live, only its own owner can register it again. Anybody else gets `RecordTaken`. While a number is reserved, only the owner it is reserved for can register it. Anybody else gets `OnHold`.
- The same recipient (owner and `muxed_id`) keeps the mark and `mark_since`, and keeps `owner_since` while the link is running. A link that had ended starts `owner_since` again: nobody saw who had the number in between, so a payer gets the warning about a new wallet. Anybody else starts with the date of today and a new mark, another customer inside the same account included.

The rules of `move_to`:

- Both wallets approve. Inside one shared account, where only the `muxed_id` changes, one approval says it all.
- Only a live link can be moved (`NotFound`, `Expired`), never to its attester (`SelfAttestation`) and never to the recipient it has (`SameRecipient`).
- `owner_since` starts again, so a payer who does not know the mark still gets the warning about a new wallet. The rest of the record stays, its end included.
- Whoever controls the old wallet can move the number, a thief included. So an app may say "moved by the wallet it had before", and never "safe".

The rules of `resolve`:

- The list must hold 1 to 8 attesters (`BadAttesterList`). Attesters that are not listed are ignored.
- A record is usable when it has not ended and is not older than `max_age`.
- If two listed attesters hold usable records for different recipients, the answer is `Conflict`.
- `Expired` means that there are records and none is usable. `NotFound` means that no listed attester has one.

### When the attester deletes a record

An attester can delete a record it vouched for, for example when the owner lost the wallet. It is also the first thing somebody with a stolen attester key would try: delete the record, then register the number for themselves. So when the attester deletes a live record, the directory reserves the number for the owner it had.

- The reservation lasts as long as that wallet had the number, and at most 7 days. A link that existed for an hour reserves the number for an hour, so a wrong link that is removed quickly does not block the real owner for long. The time counts from `owner_since`, so a link that came back after it had ended counts from the day it came back.
- If the owner comes back, the new record carries the old dates and the old mark. Payers do not see a new person.
- The owner can end the reservation early by calling `revoke` too. Nobody else can, the attester included.
- The owner's own `revoke` reserves nothing. Neither does deleting a record that has ended.

What this does not do:

- It does not keep the number online. The record is gone at once, and the owner needs a new voucher from the attester to come back.
- It does not last. The days are there to notice the deletion and to replace a stolen key. Afterwards somebody else can register the number, with another mark: standing orders and budgets refuse them, and apps can say that this is somebody new.
- It does not protect a number that nobody has linked. Whoever holds the attester's key can register that for themselves. A payer can see only that the link is recent.

### Error codes

| Code | Name               | Meaning                                                               |
| ---- | ------------------ | --------------------------------------------------------------------- |
| 100  | `NotFound`         | No listed attester has a record of this number                        |
| 101  | `Expired`          | There are records, and every one has ended or is older than `max_age` |
| 102  | `Conflict`         | Listed attesters name different recipients                            |
| 103  | `BadAttesterList`  | The attester list is empty or longer than 8                           |
| 104  | `InvalidExpiry`    | `expires_at` is not in the future, or is more than 180 days away      |
| 105  | `StaleIssuedAt`    | `issued_at` is more than 5 minutes old                                |
| 106  | `IssuedInFuture`   | `issued_at` is more than 60 seconds ahead of the ledger clock         |
| 107  | `NotAuthorized`    | The caller is neither the record's owner nor its attester             |
| 108  | `RecordTaken`      | The number is linked to somebody else                                 |
| 109  | `InvalidLookupKey` | The constructor's lookup key is not a valid G2 point                  |
| 110  | `NoAdmin`          | The contract has no admin, so its code cannot change                  |
| 111  | `SelfAttestation`  | An attester cannot own a number it vouches for                        |
| 112  | `OnHold`           | The number is reserved for the owner it had                           |
| 113  | `SameRecipient`    | The number already leads to this recipient                            |

### Events

`Registered { identifier, attester, owner, mark }`, `Moved { identifier, attester, from, to }` and `Revoked { identifier, attester, by }`. The identifier and the attester are topics. `by` is whoever called `revoke`: the owner or the attester.

## The pay contract

| Function                                                                                                                                   | Who may call                   | What it does                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `__constructor(directory: Address, tokens: Vec<Token>, oracle: Option<Address>)`                                                           | The deployer, once             | Stores the directory, the 1 to 4 tokens it pays in and the price feed. `Token { address, symbol }`: the `symbol` is the token's name in the feed, or none for a dollar token |
| `pay(from, identifier, attesters, max_age, token, amount: i128, to: MuxedAddress, accept_new, note: Option<String>, worth: Option<Worth>)` | The payer (`from`)             | Pays `amount` of `token`, in its smallest unit, to the owner of the record, after the checks                                                                                 |
| `link(attester, identifier, owner, muxed_id, discoverable, expires_at, issued_at, lines: Vec<Address>)`                                    | The attester **and** the owner | Links the number in the directory and opens the owner's trustline for each token in `lines`. Refuses itself as the attester (`SelfAttestation`)                              |
| `move_link(attester, identifier, new_owner, new_muxed_id, lines: Vec<Address>)`                                                            | The old **and** the new wallet | Moves the number in the directory and opens the new wallet's trustlines                                                                                                      |
| `directory()`, `tokens()`, `oracle()`                                                                                                      | Anyone                         | What the constructor stored. There is no admin, and none of it can change                                                                                                    |
| `keepalive()`                                                                                                                              | Anyone                         | [Pays for the storage](#storage-lifetime) of the contract                                                                                                                    |

### `pay`

`pay` runs these checks in order, and moves nothing if one fails:

1. `token` must be one of the tokens the contract was made for (`WrongToken`).
2. `amount` must be greater than zero (`InvalidAmount`).
3. `note`, if there is one, may be up to 64 bytes long (`NoteTooLong`).
4. `from` must approve the call.
5. It calls `resolve` on the directory. `NotFound`, `Expired`, `Conflict` and `BadAttesterList` come back with the directory's own codes.
6. `to`, the recipient the payer confirmed, must still be the record's owner with the same `muxed_id` (`RecipientMismatch`).
7. If the wallet has had the number for less than 7 days, `accept_new` must be true (`NewOwnerNotAccepted`).
8. With `worth`, the amount must be worth what the payer was told ([below](#worth-a-fair-rate)).

Then it transfers the token straight from `from` to `to` and emits `Paid { identifier, from, to, attester, token, amount, mark }`. The first three are topics. The mark is there so that a payer's app can find out from the payer's own history whom they paid before.

The payer signs once, and that signature covers every argument above and the one transfer under it. The note is one of the arguments, so it is as public as the rest of the transaction.

This is why a payment signed before an unlink fails after it, and one signed before a move does not pay the old wallet: step 5 runs when the transaction runs, not when it was signed. `pnpm chain:proof` shows both on testnet.

### `worth`: a fair rate

```rust
pub struct Worth {
    pub dollars: i128,    // what the payer was told, with 7 decimals
    pub max_off_bps: u32, // how far off it may be, in hundredths of a percent (at most 500)
}
```

An app that shows "$5" and sends XLM asks the payer to trust its rate. With `worth`, Stellar checks it: the contract asks the price feed inside the payment and refuses when the amount is worth more or less than `dollars`, by more than `max_off_bps`.

- The price may be at most 15 minutes old (`StalePrice`); the feed writes a new one every 5 minutes. No price, or one that makes no sense, stops the payment (`NoPrice`).
- A token without a `symbol` counts as one dollar, so no feed is asked.
- The payer signs a fixed amount, and the contract says only yes or no. A price that jumps can stop a payment and never makes it cost more.
- `worth: None` asks nothing of the feed, so payments go on when the feed is down.

### `link` and `move_link`

`link` calls `register` with its first seven arguments and then `trust` on each token in `lines`. Without a trustline a classic account can receive XLM, but not a dollar token. `move_link` does the same around `move_to`, for the new wallet.

- The owner signs once, for `link` and the calls under it. The attester signs for the `register` call alone, so the same voucher works for `link` and for a direct `register`. In a move, the old wallet signs for `move_to` alone.
- Each token in `lines` must be one the pay contract was made for (`WrongToken`).
- A trustline locks 0.5 XLM of the owner's own balance. Opening one that exists does nothing, and so does opening one for an owner that is a contract.
- XLM needs no trustline. Naming the XLM contract in `lines` fails, so leave it out.
- If any part fails, nothing is kept: no record, no move and no trustline.

### Error codes of the pay contract

| Code       | Name                  | Meaning                                                                               |
| ---------- | --------------------- | ------------------------------------------------------------------------------------- |
| 100 to 113 | (the directory's)     | The errors of `resolve`, `register` and `move_to`, with the same numbers              |
| 120        | `WrongToken`          | The token is not one this contract was made for                                       |
| 121        | `InvalidAmount`       | `amount` is zero or negative                                                          |
| 122        | `RecipientMismatch`   | The number no longer leads to `to`                                                    |
| 123        | `NewOwnerNotAccepted` | The wallet has had the number for less than 7 days, and `accept_new` is false         |
| 125        | `NoteTooLong`         | The note is longer than 64 bytes                                                      |
| 126        | `BadTokenList`        | The constructor's token list is empty, longer than 4 or names a token twice           |
| 127        | `NoPrice`             | The price feed has no usable price for this token                                     |
| 128        | `StalePrice`          | The last price is more than 15 minutes old                                            |
| 129        | `UnfairRate`          | The payment is not worth what the payer was told                                      |
| 130        | `InvalidWorth`        | `worth` is not a positive number of dollars with a margin of at most 500 (that is 5%) |

When the token itself refuses, its own number comes back, in every contract here. The ones to expect are 2 (a trustline for XLM), 9 (the [allowance](#where-the-money-is) ended or is too small), 10 (the payer's balance is too small), 13 (the recipient has no trustline for this token) and 14 (the owner cannot afford the 0.5 XLM for a new one).

## The mandate contract

Permission to pay a person later, in two forms:

- **A standing order**: "send Mum 50 dollars every month, six times". Anyone may trigger a payment that is due, and nothing else. Nothing on Stellar starts by itself, so somebody has to: [`pnpm chain:orders`](../scripts/chain-orders.mjs) triggers all that are due, and [a job](../.github/workflows/orders.yml) runs it twice a day for the public site.
- **A budget for an assistant**: "this assistant may pay these three people, at most 20 dollars in any seven days". The assistant signs with a key of its own, and that key can do nothing else with the payer's money.

Both name people and not wallets: the identifier of a number and the mark of its holder. Every payment reads the directory again. If the person has moved the number to another wallet, the money follows them. If the link has ended, nothing moves until the same wallet has linked the number again. If the number was unlinked, or somebody else has it now, nothing moves any more.

| Function                                                                                                  | Who may call  | What it does                                                                                                                                                             |
| --------------------------------------------------------------------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `__constructor(directory: Address, tokens: Vec<Address>)`                                                 | The deployer  | Stores the directory and the 1 to 4 tokens it pays in. There is no admin                                                                                                 |
| `order(from, attester, identifier, mark, token, amount, every_secs, times, first_at, note) -> u64`        | The payer     | Makes a standing order and returns its id. `first_at: 0` means right away                                                                                                |
| `run(id)`                                                                                                 | Anyone        | Makes the payment of an order that is due. It pays once, whatever the delay: payments that were missed are skipped and not made up for                                   |
| `allow(from, spender, attester, people: Vec<Person>, token, limit, window_secs, until) -> u64`            | The payer     | Lets `spender` pay up to 10 people, at most `limit` in any `window_secs`, before `until`. In all it is at most `limit` for each window that fits, rounded to the nearest |
| `spend(id, identifier, amount, note)`                                                                     | The assistant | Pays one of those people                                                                                                                                                 |
| `stop(id)`                                                                                                | The payer     | Ends an order or a budget at any moment, always. The allowance is lowered with it when the payer's approval covers the new sum, and it is never raised                   |
| `get_order(id)`, `get_allowance(id)`, `orders_of(from)`, `allowances_of(from)`, `directory()`, `tokens()` | Anyone        | What there is. Orders and budgets are public, like everything on a ledger                                                                                                |
| `keepalive()`                                                                                             | Anyone        | [Pays for the storage](#storage-lifetime) of the contract                                                                                                                |

The limits: a budget ends at most 160 days after it was made, and every payment of an order is due within 160 days of the day it was set up, because the network keeps an allowance for 180. A period is between 60 seconds and 160 days. A payment that nobody triggered in time can still be made until the next one would have been due, the last one for one more period, as long as the token still honours the allowance: the network keeps it for about 180 days after the payer last approved something in that token. An order pays at most once in each period, so a payment that was triggered late can be followed directly by the next one. A payer has at most 10 rules, and rules that ended make room. One window holds at most 32 payments.

The limit of a budget holds in **every** window of that length, wherever it starts. The contract keeps the payments of the last window and adds them up. One number that shrinks with time would be simpler and would let almost twice the limit through.

### Where the money is

In the payer's own wallet, until the moment it is paid. The contract never holds any. It has an allowance on the payer's token (`approve`), and the only code that uses it is the two payments above.

A token knows one allowance per payer and contract, so all rules of a payer in one token share it. When the payer approves a new rule, it is set to exactly the sum of what their rules in that token can still use. When a rule is stopped or has run out, it is lowered to that sum if the payer's approval covers it, and it is never raised. A payer who takes the allowance back at the token stops every rule in that token at once. Rules that the token allows less than they need do not come back: the next rule the payer approves there is counted alone and those older ones are removed, also when it was the network that let the allowance go. A new order or budget is refused when another rule paid between signing and sending, because the signed sum no longer fits; a payer who is kept from it that way stops that rule first, which always goes through. One thing stays open: when an order skipped payments and then made its last one, what the skipped payments would have used stays allowed until the payer next approves or stops something in that token. No rule can use it. A wallet with too little money makes one payment fail (error 10) and breaks nothing: the order waits, and a later `run` can pay.

A record that leads into a shared account is refused (`SharedAccount`): an allowance cannot name the customer, and the money would reach the wrong one.

### Error codes of the mandate contract

| Code       | Name              | Meaning                                                                      |
| ---------- | ----------------- | ---------------------------------------------------------------------------- |
| 100 to 103 | (the directory's) | The errors of `resolve`: 100 when the number was unlinked, 101 when it ended |
| 140        | `PersonChanged`   | Somebody else has the number now                                             |
| 141        | `SharedAccount`   | The number leads into a shared account, which cannot be paid from here       |
| 142        | `WrongToken`      | The token is not one this contract was made for                              |
| 143        | `InvalidAmount`   | The amount is not positive, or too large to count                            |
| 144        | `NoteTooLong`     | The note is longer than 64 bytes                                             |
| 145        | `InvalidSchedule` | The times do not fit: too often, never, or more than 160 days apart or ahead |
| 146        | `NoRule`          | There is no such rule, or it is not of this kind                             |
| 147        | `NotDue`          | The next payment is not due yet                                              |
| 148        | `Ended`           | The rule has ended                                                           |
| 149        | `NotInRule`       | This person is not in the budget                                             |
| 150        | `OverLimit`       | More than the limit allows, in this window or in all                         |
| 151        | `TooManyPayments` | More than 32 payments in one window                                          |
| 152        | `BadPeopleList`   | The list of people is empty or longer than 10                                |
| 153        | `TooManyRules`    | The payer has 10 rules already                                               |
| 154        | `BadTokenList`    | The constructor's token list is empty or longer than 4                       |

Its events are `Ordered`, `Ran`, `Allowed`, `Spent` and `Stopped`. Each has the id and the payer as topics; `Ran` and `Spent` add the wallet that was paid, and `Allowed` the `spender`. `Ordered`, `Ran` and `Spent` name the `attester` and the `mark` next to the identifier, as `Paid` does: the same identifier can lead somewhere else under another attester, so a reader counts only the events of an attester it trusts.

## The contract for real numbers

The directory lists a number when an attester vouches for it. For made-up numbers that is our number service, which has a key, so its word has to be trusted. This contract is an attester that nobody has a key to. It vouches for a number when Telegram has signed that it belongs to the person who links it, and for nothing else. It has no owner and no list to edit, and nobody can change it.

It never gets Telegram's answer itself, because the phone number is in there and everybody can read the ledger. It gets Telegram's signature under that answer, and a **zero-knowledge proof** about it from the person's own device. How the two are made, what the proof shows and who can still cheat is in [docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md#proving-a-real-number).

| Function                                                                 | Who may call                                                     | What it does                                                                                                                                                   |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `__constructor(directory: Address, app: u64, telegram_key: BytesN<256>)` | The deployer, once                                               | Stores the directory, the Telegram bot that people log in to, and Telegram's public key (RSA). Refuses a key that is even or shorter than 2048 bits (`BadKey`) |
| `__check_auth(payload, evidence: Evidence, contexts)`                    | The network, when the directory asks for the attester's approval | Approves one link, after the checks below                                                                                                                      |
| `check(identifier, owner, evidence)`                                     | Anyone                                                           | Looks at the signature and the proof again, at any time later. All it needs is on the ledger                                                                   |
| `tie(owner) -> BytesN<32>`                                               | Anyone                                                           | 32 bytes that stand for this wallet, this network and this contract. An answer of Telegram's counts only when it was made for them                             |
| `config() -> Config`, `circuit() -> BytesN<32>`                          | Anyone                                                           | What it was made with, and the SHA-256 of the key that proofs have to fit                                                                                      |
| `keepalive()`                                                            | Anyone                                                           | [Pays for the storage](#storage-lifetime) of the contract                                                                                                      |

```rust
pub struct Evidence {           // what stands in place of a signature
    pub digest: BytesN<32>,     // SHA-256 of the answer that Telegram signed
    pub made_at: u64,           // when Telegram made it, in seconds
    pub proof: Bytes,           // 9,536 bytes
    pub signature: BytesN<256>, // Telegram's
}
```

### What it checks

In this order. The first thing that is wrong ends it:

1. It is asked for exactly one call: `register` of its own directory, with itself as the attester (`NotALink`). So it never approves a `revoke`, a transfer or anything else, also not next to a good link.
2. Telegram's answer is at most 15 minutes old, and at most 60 seconds ahead of the ledger clock (`NotFresh`).
3. The link ends at most 31 days after the answer (`TooLong`). The SDK asks for 30. Numbers change hands, so the person shows it again every month.
4. Telegram signed the `digest`: RSA with 2048 bits, PKCS #1 v1.5 and SHA-256 (`BadSignature`). Stellar has no function for that, so [rsa.rs](telegram-attester/src/rsa.rs) does the arithmetic.
5. The proof is good for this link (`BadProof`). The contract puts together itself what the proof has to be about: the digest, the time, its own bot, the identifier in the call, and the `tie` of the owner in the call.

So the same evidence is worth nothing for another wallet or another number, on another network, or at another copy of this contract. It is no secret either: everybody can read it on the ledger.

The wallet approves the same call on its own, as with any other attester. That covers what this contract does not look at, `muxed_id` and `discoverable`. The rules of the directory stay as they are: while a number is linked, only its own wallet can link it again, and that keeps the mark.

This attester cannot take a number offline, because nobody can ask it to. A real number is unlinked by its wallet, or by time.

| Code | Name           | Meaning                                                                 |
| ---- | -------------- | ----------------------------------------------------------------------- |
| 1    | `BadKey`       | The constructor's key is not a 2048-bit RSA key                         |
| 2    | `NotALink`     | It is asked to approve something else than one link                     |
| 3    | `NotFresh`     | Telegram's answer is too old, or from the future                        |
| 4    | `TooLong`      | The link would last too long                                            |
| 5    | `BadSignature` | Telegram did not sign this                                              |
| 6    | `BadProof`     | The proof is not about this number, this wallet, this bot and this time |

`check` returns them. When the directory asks, the network says only that an approval was not accepted (`Error(Auth, InvalidAction)`), and the code is in the diagnostic events of the transaction.

### What it rests on

- **Telegram.** It says who has which number. Our word is not needed for that any more, and Telegram's is. It can also find out which wallet its user linked, because it knows the answer that it signed.
- **Telegram's key stays the same.** When it changes, a new contract is needed, and people have to link again.
- **The page is honest at the moment of linking.** One that is not could ask Telegram for an answer for another wallet than the one it shows. No contract can see that.
- **The code is right, and none of it is audited as it is used here.** Nobody has audited this contract or the [circuit](../circuits/telegram-number/src/main.nr). The checker is the crate [`ultrahonk_soroban_verifier`](https://crates.io/crates/ultrahonk_soroban_verifier/0.2.0-beta.1) by Nethermind, in exactly the version 0.2.0-beta.1, which is a beta. OpenZeppelin audited its version 0.1, which was for older proof tools and for proofs that hide nothing. [What came after that](https://github.com/NethermindEth/rs-soroban-ultrahonk/blob/f5b60dde0eee88506598aaea8b5a2881d6666129/audits/README.md) is outside the audit, and it is what this contract uses: the move to the present tools, and the part for proofs that hide something. So all of this is for the test network only.
- **The tools and the curve behind the proofs.** The checker fits one version of the proof tools and no other: Noir 1.0.0 and Barretenberg 6.1.0. The curve that the proofs stand on, BN254, has been called insecure, in December 2026 by the Ethereum Foundation, though nobody has shown a break in public. So a link of this contract is for trying out, and nothing of value should depend on it: [what is known, and what it takes](../SECURITY.md#known-and-not-solved-yet).

And what it does not say: **that a number has only one identifier.** Whoever makes the proof can put a wrong secret into it, and gets another identifier for their own number. Nobody ever looks for that one, so it does no harm when somebody pays a number they know. But a contract that gives something once for each number must not take this contract's word. [one-per-number](examples/one-per-number) names an attester that has a key and works out the identifier itself.

### Check it yourself

```sh
pnpm chain:telegram    # the whole way on testnet in about a minute, with a pretend Telegram
pnpm chain:practice    # the same with the contract for the practice login, and why its key does no harm
pnpm circuit:check     # makes the circuit's key from its source, and compares it with circuit/vk.bin
stellar contract invoke --network testnet --send no \
  --source-account GAHB4NJZPQZ4N74SNJHGTJPOD7LAHBGTEWYDVQEHTTNDB6NFYXJHKPZB \
  --id CANRMO3V424M4JO2TXWJSSIQFP7F2DE6IABME7B6S7HM4LJ4SC3KP73Z -- config
```

- [scripts/chain-telegram.mjs](../scripts/chain-telegram.mjs) links a made-up number, pays it as somebody else and unlinks it. In between it takes the evidence from the ledger and tries it again for another wallet, for another number, with another signature and for 90 days. It prints a link to each transaction, the refused ones included.
- [scripts/chain-practice.mjs](../scripts/chain-practice.mjs) links a practice number on the demo and pays it. It shows that the contract for real numbers refuses the same login. Then it has the practice contract vouch for a number outside the hundred, and shows that this record counts for nobody.
- `config` is a reading: any account's address will do, and nobody signs. It gives the key that the demo's contract has for Telegram. [Telegram publishes its keys](https://oauth.telegram.org/.well-known/jwks.json), and this one is called `oidc-1` there.
- `circuit` instead of `config` gives the SHA-256 of `circuit/vk.bin`: `68d2cfbcfe17f17edc5ea0bd7e72a6d5de908fb3e06c60f2e060722e59aef20f`.
- [Comparing the code](#check-that-the-deployed-code-is-this-source) works for this contract as for the others. CI does that and `pnpm circuit:check` for every commit.

## Build your own contract on it

[examples/one-per-number](examples/one-per-number/src/lib.rs) gives a gift to each phone number, once, whatever wallet it comes from. It is about a hundred lines and uses nothing of Mergen but the crate [mergen-interface](interface/src/lib.rs):

```rust
let directory = DirectoryClient::new(&env, &terms.directory);
let found = directory.resolve(&identifier, &vec![&env, terms.attester], &0);
if found.record.owner != who || found.record.muxed_id.is_some() {
    return Err(Error::NotYours);
}
```

Four things to get right:

- **Fix the attester, or let your user choose it knowingly.** Anybody can vouch for themselves, so an attester that the caller names proves nothing.
- **Do not take the word of the contract for real numbers when you count people.** It says whose number it is, and not that the person has [no second identifier](#what-it-rests-on) for it. For a payment that is enough, for a gift or a vote it is not.
- **Decide about `muxed_id`.** A record that has one leads into a shared account, for example an exchange's. The owner alone does not say whose money it is.
- **Compare the mark when you mean a person**, and the owner when you mean a wallet.

The directory's errors arrive as 100 to 113, so start your own codes elsewhere. The crate is not on crates.io: use it from this repository, as a git or path dependency.

## Storage lifetime

Contract storage on Stellar is rented. An entry whose lifetime runs out is archived by the network, and someone has to restore it before it can be used again.

- **A record** is paid for until it ends, and a fifth longer, by whoever registers it. Anyone can do it again with `extend` while the record is live.
- **A reservation** is stored for about 30 days and then disappears by itself. It counts for 7 days at most.
- **A standing order and a budget** are paid for until they end, by the payer who makes them.
- **The contracts themselves** (the instance and the code) are extended only on purpose, for at most 180 days at a time.

```sh
pnpm chain:keepalive
```

[scripts/chain-keepalive.mjs](../scripts/chain-keepalive.mjs) extends all contracts of both deployments to the longest the network allows, from a throwaway account that Friendbot funds. It needs no key of this project, so anyone can run it. For each contract it prints the date it was stored until before and after, and a link to the transaction.

The script last ran for all eleven contracts that are in use on 2026-12-24, after the one for the practice login was made. Most of them had been extended the evening before, and kept that date. As the network said then, they are stored until about 2027-06-21: the first of them until ledger 9,515,339, and the three that check logins until 9,516,848. The dates are estimates from the pace of the network, one ledger in five seconds. A new contract lives for seven days until this script has extended it.

## What it costs

Stellar charges for storage by size and time, and for almost nothing else here. Measured on testnet on 2026-12-17 (the real number on 2026-12-23), and on the main network in the launch of 2026-12-19:

| Call                           | On testnet | On the main network, as charged in the launch |
| ------------------------------ | ---------- | --------------------------------------------- |
| Link a number for 90 days      | 0.34 XLM   | 0.08 XLM                                      |
| Link a real number for 30 days | 0.06 XLM   | It is not there                               |
| Move it to another wallet      | 0.002 XLM  | 0.002 XLM                                     |
| Pay, with or without `worth`   | 0.001 XLM  | 0.001 XLM                                     |
| Unlink                         | 0.0004 XLM | 0.0004 XLM                                    |

A real number needs more work than all the rest. For [one link](https://stellar.expert/explorer/testnet/tx/5255ba229f11dc7b5100585e8b11b0de2b54813a67cc7b22068e8098339e9474) the network counted 158 million instructions and 7 MB of memory, where a transaction may take 400 million and 41.9 MB. The transaction had set 165 million instructions aside, which is 41% of that limit, and it has 12,092 bytes of the 132,096 that one may have. Of the 0.06 XLM, 0.05 is rent for the record. The rest is about 0.008 XLM, and that is also what a link that is refused costs. The price of storage on testnet moves, also within a day: earlier on 2026-12-23 a link of a real number cost 0.04 XLM, and the first line would have been about 0.1 XLM then. On 2026-12-24 such a link cost 0.03 XLM.

The right column is what the main network charged for the transactions that the README links. Putting the code of the directory and the pay contract there cost 30.06 XLM (15.69 and 14.37), and creating the two contracts 0.16 XLM.

That is why the code is kept small. One thing is easy to miss: a `///` comment on a public item becomes part of the deployed code, and the network charges for each of its bytes. So those comments are one line long here, and the reasons are in ordinary `//` comments and on this page.

## Build and test

```sh
cd contracts
cargo test                                               # 203 tests: directory 65, pay 50, mandate 44, real numbers 40, one per number 4
cargo fmt --all -- --check
cargo clippy --all-targets --locked -- -D warnings
stellar contract build                                   # the wasm files, in target/wasm32v1-none/release
```

The toolchain is pinned in [rust-toolchain.toml](rust-toolchain.toml): Rust 1.96.0 with the `wasm32v1-none` target. CI runs the same four commands. The wasm build goes through the Stellar CLI (30.0.0 or later): `soroban-sdk` 30 refuses a plain `cargo build` for the wasm target. `pnpm contracts:build` runs it from the repository root.

The tests run in the Soroban test environment, with no network. Five kinds are worth knowing:

- **Attacks.** A dishonest attester takes a number offline, waits and links it to itself: the mark differs, and a standing order refuses ([mandate/src/test.rs](mandate/src/test.rs)). It links and unlinks again and again to get a mark back ([directory/src/test_person.rs](directory/src/test_person.rs)). A price moves, is old or is missing ([pay/src/test_rate.rs](pay/src/test_rate.rs)). An assistant tries to get more than its limit out of any window, with random payments.
- **Real signatures.** Classic accounts with ed25519 keys call the contracts as wallets do, with the network's XLM contract and a dollar token that needs a trustline ([pay/src/test_signed.rs](pay/src/test_signed.rs), [mandate/src/test_signed.rs](mandate/src/test_signed.rs)). A signature on other arguments, somebody else's signature and one that was used before are all refused, and nothing is kept.
- **Real proofs.** Two proofs about logins at the pretend Telegram go through the directory and this contract, and nothing is mocked ([telegram-attester/src/test.rs](telegram-attester/src/test.rs)). Then everything that has to be refused: evidence for another wallet, number, bot, contract, network or directory, old answers, a change in every part of the proof, a good proof of the kind that hides nothing, and every call that is not one link. Rust cannot make these proofs, so [scripts/telegram-fixtures.mjs](../scripts/telegram-fixtures.mjs) made them once. The one that hides nothing was made by hand in the same way, with Barretenberg's `disableZk: true`: the script does not write it.
- **Somebody else's test cases.** The signature check gives the right answer to all 257 cases of [Project Wycheproof](telegram-attester/src/rsa/wycheproof/README.md) for its kind of key: it accepts 7 and refuses 250. Each byte around the hash counts, and the arithmetic is compared with that of another library, on random numbers ([telegram-attester/src/rsa/test.rs](telegram-attester/src/rsa/test.rs)).
- **A random walk.** A thousand random steps on one number, each checked against the rules, written down a second time ([directory/src/test_walk.rs](directory/src/test_walk.rs)).

`pnpm chain:deploy` puts a new sandbox on testnet with throwaway keys and rewrites `deployments/sandbox.json`; `pnpm chain:deploy demo` does the same for the demo. With `--only telegram` it makes a new contract for real numbers and leaves the others, and `demo --only practice` does that for the practice login. Run it only when the contracts change.
