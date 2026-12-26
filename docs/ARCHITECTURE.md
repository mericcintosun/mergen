# Architecture

With Mergen, people on Stellar pay a phone number. The number leads to the wallet its owner has today. The owner can move it to another wallet or turn it off, and a payer can tell whether it still belongs to the same person.

This document says how that is built: the parts, what travels between them, where each piece of state lives, and what is weak. What the product does and how to check it is in the [README](../README.md). How to use it from your own app is in [INTEGRATE.md](INTEGRATE.md).

Everything here runs on **Stellar's test network**, with test money. [On the main network](#on-the-main-network) says what is different there. Where this document gives a number, it comes from the code, or it was measured on 2026-12-17, and on 2026-12-23 for [real phone numbers](#proving-a-real-number).

## Contents

- [The parts](#the-parts)
- [The directory](#the-directory)
- [The person behind a number](#the-person-behind-a-number)
- [The pay contract](#the-pay-contract)
- [The mandate contract](#the-mandate-contract)
- [An example: one gift for each number](#an-example-one-gift-for-each-number)
- [Finding a number without showing it](#finding-a-number-without-showing-it)
- [The flows](#the-flows)
- [Live rates](#live-rates)
- [Proving a real number](#proving-a-real-number)
- [The passkey wallet](#the-passkey-wallet)
- [Web app](#web-app)
- [HTTP interfaces](#http-interfaces)
- [Packages](#packages)
- [Run it](#run-it)
- [Configuration](#configuration)
- [Hosting](#hosting)
- [On the main network](#on-the-main-network)
- [Limits and known weaknesses](#limits-and-known-weaknesses)

## The parts

```mermaid
flowchart TB
  subgraph clients["What people use"]
    wallet["A Stellar wallet"]
    apps["Our web app, or any app with the SDK"]
  end

  telegram["Telegram: who has which real number"]

  subgraph services["Three small services"]
    addresses["Wallet address service"]
    numbers["Number service"]
    blind["Blind lookup service"]
  end

  subgraph stellar["Contracts on Stellar"]
    mandate["Mandate: pays later"]
    pay["Pay: pays now"]
    directory["Directory: whose number is it"]
    attester["Telegram attester: is a real number theirs"]
    prices["Reflector: prices"]
  end

  wallet -- "+number*domain" --> addresses
  apps -- "a voucher for a made-up number, rates" --> numbers
  apps -- "a blinded point" --> blind
  apps -- "a login" --> telegram
  addresses -- "who has it?" --> numbers
  numbers -- "reads" --> directory
  apps -- "link, move, pay, turn off" --> stellar
  mandate -- "reads the number again" --> directory
  pay -- "reads the number again" --> directory
  pay -- "reads the price" --> prices
  directory -- "asks before it links a real number" --> attester
```

| Path                                                                                           | What it is                                                                                     | Where it runs                      |
| ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------- |
| [contracts/directory](../contracts)                                                            | Which wallet a number leads to, and who holds it                                               | Stellar                            |
| [contracts/pay](../contracts)                                                                  | Pays a number, and checks it again inside the payment                                          | Stellar                            |
| [contracts/mandate](../contracts)                                                              | Payments later: standing orders, and a budget for an assistant                                 | Stellar                            |
| [contracts/telegram-attester](../contracts)                                                    | Vouches for real numbers. It checks what Telegram has signed, and nobody has a key to it       | Stellar                            |
| [ultrahonk_soroban_verifier](https://crates.io/crates/ultrahonk_soroban_verifier/0.2.0-beta.1) | Checks zero-knowledge proofs. Not ours: a published Rust library                               | Inside that contract               |
| [circuits/telegram-number](../circuits/telegram-number)                                        | What such a proof shows about Telegram's answer                                                | Built into that contract, as a key |
| [contracts/interface](../contracts)                                                            | The types, errors and clients that another contract needs                                      | Any contract                       |
| [services/attester](../services/attester)                                                      | The number service: vouches for made-up numbers, answers lookups, keeps rates, triggers orders | A Cloudflare Worker, or hosted     |
| [services/pepper](../services/pepper)                                                          | The blind lookup service: helps to find a number without learning it                           | A Cloudflare Worker, or hosted     |
| [services/bridge](../services/bridge)                                                          | The wallet address service: Stellar's standard address lookup (SEP-0002)                       | A Cloudflare Worker, or hosted     |
| [services/hosted](../services/hosted)                                                          | The same three behind one handler, for a deployment on one origin                              | One Node function                  |
| [services/limits](../services/limits/src/index.ts)                                             | How often a caller may ask, for two of the services                                            | Wherever they run                  |
| [packages/core](../packages/core)                                                              | Phone numbers, the blind evaluation, identifiers, pictures. No network code                    | Browser, services, scripts         |
| [packages/sdk](../packages/sdk)                                                                | Everything an app needs: pay, look up, link, move, unlink, orders, budgets, rates              | Browser, services, scripts         |
| [packages/passkey](../packages/passkey)                                                        | A Stellar account that opens with a fingerprint, a face or a screen lock                       | Browser                            |
| [packages/telegram-proof](../packages/telegram-proof)                                          | Makes the proof for a real number, on the person's device                                      | Browser, Node                      |
| [packages/cli](../packages/cli)                                                                | `mergen find` and `mergen pay`, from a terminal                                                | Node                               |
| [packages/mcp](../packages/mcp)                                                                | A server that lets an AI assistant pay people, within a budget that Stellar enforces           | Node                               |
| [apps/web](../apps/web)                                                                        | The site and the app                                                                           | Browser                            |
| [examples](../examples)                                                                        | Twelve small programs that use Mergen as an outsider would                                     | Wherever you copy them             |
| [scripts](../scripts)                                                                          | Set-up, deployment, the proof, the check of the deployed code, and the main-network launch     | Node                               |

Almost every folder has a README with its interface and its tests. This document does not repeat them.

### What each part sees

The phone number is kept out of every place that does not need it.

| Part                   | The phone number                                                                                                                     | Keys it holds                                                                                                                                              | Money                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| The browser            | Yes, in memory. One copy outlives the tab, sealed so that only the person's passkey opens it                                         | The test wallets' keys, in memory. The passkey wallet's key, for a moment; that of a smart wallet never leaves the passkey. A browser wallet keeps its own | Signs for its own wallets                         |
| Number service         | The demo numbers it hands out, and a number sent to `POST /v1/lookup`. It stores none. When a real number is linked, it is not asked | The attester key, which signs vouchers for made-up numbers, and one made from it, which pays order fees. The lookup key                                    | Pays the fee of orders it triggers, in test money |
| Blind lookup service   | No. It gets a random-looking point                                                                                                   | The lookup key                                                                                                                                             | None                                              |
| Wallet address service | Yes, in every question. It keeps nothing                                                                                             | None                                                                                                                                                       | None                                              |
| Telegram               | A real one: it says whose it is. It can also find out [which wallet](#what-it-does-not-do) was linked                                | The key that it signs its answers with                                                                                                                     | None                                              |
| The contracts          | No. They see an identifier, 32 bytes that do not show the number                                                                     | None                                                                                                                                                       | They move it and never hold it                    |

Soroban RPC, Horizon, Friendbot and Reflector are public services and not part of this project. Nothing here sends them a phone number.

## The directory

The directory ([contracts/directory](../contracts/README.md#the-directory-contract)) has one record for each pair of **identifier** and **attester**. A record says: _according to this attester, the number behind this identifier belongs to this wallet_.

| Field          | What it says                                                                                            |
| -------------- | ------------------------------------------------------------------------------------------------------- |
| `owner`        | The wallet that is paid                                                                                 |
| `muxed_id`     | One customer inside a shared account, such as an exchange's, or nothing. Mergen's own records have none |
| `owner_since`  | Since when the number leads to this wallet                                                              |
| `mark`         | A number that Stellar drew for the **person** who holds it                                              |
| `mark_since`   | Since when that person has it, whatever wallet was behind it                                            |
| `verified_at`  | When the attester last vouched for it                                                                   |
| `expires_at`   | When it stops counting, at most 180 days after it was vouched for                                       |
| `discoverable` | The owner agreed to be found by name lookups                                                            |
| `key_version`  | Which lookup key made the identifier                                                                    |

**Attesters.** An attester is whoever vouches that a number belongs to a wallet: somebody with a key, or a contract with rules. This project has one of each, our number service for made-up numbers and [a contract that nobody controls](#proving-a-real-number) for real ones. Anybody can be an attester, and the directory keeps no list of them. A reader names the attesters it trusts, one to eight, each time it calls `resolve`. Records of attesters that are not on the list do not exist for that reader. When two that are on it name different wallets for a number, the answer is `Conflict`, and nothing is paid.

**Who can change a record:**

| Call       | Who has to approve         | What stays                                                                                                                         |
| ---------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `register` | The attester and the owner | For the same wallet, `mark` and `mark_since`, and `owner_since` unless the link had ended. For anybody else, all three start again |
| `move_to`  | The old and the new wallet | `mark`, `mark_since` and `expires_at`. `owner` and `owner_since` are new                                                           |
| `revoke`   | The owner, or the attester | Nothing. After the attester's, the number is reserved for its owner for a while                                                    |

- **A live number has one owner.** `register` for somebody else fails with `RecordTaken`, whoever signs.
- **A move does not involve the attester.** It can neither refuse nor delay it. A link that has ended cannot be moved.
- **Whoever controls the old wallet can move the number**, a thief included. So an app may say "moved by the wallet it had before" and never "safe". `owner_since` starts again, so a payer who does not know the mark is still warned about a new wallet.
- **Unlinking does not involve the attester either.** The owner's `revoke` deletes the record, and nothing is left behind.
- **When the attester deletes a live record**, the number stays reserved for the owner it had: as long as they had held it, and at most 7 days. If they come back in that time, they are the same person, with the same mark. This slows down somebody who has stolen the attester's key. The contract that vouches for real numbers never deletes one.
- **Nobody can change the code.** The directory was created without an admin, so `upgrade` fails with `NoAdmin`.

The contract has no function that lists records, or that finds a number from a wallet. Every function, event and error code is in [contracts/README.md](../contracts/README.md).

## The person behind a number

An address can only say which wallet is being paid. It cannot say whether a new wallet means "she changed wallets" or "somebody else has her number now". The **mark** tells the two apart.

### When the mark stays, and when it changes

| What happens                                                                        | The mark |
| ----------------------------------------------------------------------------------- | -------- |
| The same wallet renews the link, in time, or later if nobody else had it in between | Stays    |
| The owner moves the number to another wallet, and both wallets approve              | Stays    |
| The attester deletes the record, and the owner comes back during the reservation    | Stays    |
| Anybody else gets the number                                                        | Is new   |
| The owner unlinks the number and links it again later                               | Is new   |

Each number has its own mark. Somebody with two numbers has two marks that say nothing about each other.

### How it is drawn

The ledger draws it when a person first gets the number: the directory takes 256 KiB from the network's random source, hashes them with SHA-256 and keeps the first 32 bits ([`draw_mark`](../contracts/directory/src/lib.rs)). Neither the person nor the attester picks it. It is public, and it does not have to be secret.

It is not worked out from the wallet's address. If it were, a thief could try addresses at home until one gives the same mark.

### The three pictures

People cannot compare 32 bits. So an app shows 21 of them as three pictures, out of a list of 128 ([pictures.ts](../packages/core/src/pictures.ts)). The owner sees them on their own screen, and the payer sees the same three before they pay.

- **The first time**, the payer can ask: "Which pictures do you see?" A typing mistake, or a number that has changed hands, shows at once.
- **After that**, the app remembers the mark and the wallet of everybody who was paid, and says which it is: the same person, the same person with a new wallet, or somebody else.

The list is frozen. Another order or another picture would change what people see for numbers that are linked already. Code never compares pictures. It compares the whole mark.

### What a dishonest attester can do

This is about an attester with a key, such as ours for the made-up numbers. The contract for real numbers has none, and [other things can go wrong there](#who-can-still-cheat-and-who-cannot-any-more).

An attester with a key can vouch for the wrong wallet when **nobody has linked the number**. That is what "trusting an attester" means, and the directory cannot take it away.

With a number that is linked it can do less:

1. It can delete the record. Then the number is reserved for its owner for up to 7 days.
2. After that it can link the number to somebody else, who gets **another mark**. A payer who knows the old mark sees that it is another person. Standing orders and budgets pay nobody.
3. It can try to get the old pictures back by drawing again and again, and it can do that many times in one transaction. That is why a draw is slow on purpose: it takes about 15 million instructions, and a whole ledger has room for fewer than 40 of them. Copying three pictures takes about two million draws, which is days of everything Stellar can do. Copying the whole mark, which is what code compares, takes about two thousand times as many.

## The pay contract

`pay` ([contracts/pay](../contracts/README.md#the-pay-contract)) moves money from the payer to the owner of a number. The payer signs once, and the signature covers everything: which number, whose word about it, which wallet, how much, the note, and what it is worth.

**What it checks, when the payment runs and not when it was signed:**

| Check                                                                             | What it stops                                                             |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| The token is one of those the contract was made for, and the amount is above zero | A payment in something else                                               |
| The number is linked now, according to an attester the payer named                | A payment after an unlink, or after the link has ended                    |
| It leads to the wallet the payer was shown (`to`)                                 | A payment that was signed before the number moved or changed hands        |
| That wallet has had the number for 7 days, or the payer said yes (`accept_new`)   | Paying a wallet that is new to the number without having been told        |
| The amount is worth what the payer was told (`worth`, when it is given)           | Paying five dollars' worth of XLM that is not worth five dollars any more |

Then the money goes straight from the payer's account to the recipient's. The contract never has a balance. If a check fails, nothing moves and the payer has lost a fee of about 0.001 XLM.

**`worth` and the live rate.** In XLM, the payer is shown dollars. `worth` says how many, and how far off they may be, at most 5%. The contract asks Reflector for the price inside the payment. A price that is more than 15 minutes old does not count (`StalePrice`), and neither does a missing one (`NoPrice`). If the amount is worth too little or too much, the payment is refused (`UnfairRate`). The payer signs a fixed amount, so a price can stop a payment and can never make it cost more. A dollar token needs no price: a dollar is a dollar.

**`link` and `move_link`** call the directory's `register` and `move_to`, and open the wallet's line for dollars in the same approval. Without a line, a Stellar account can receive XLM but no dollars.

The directory, the tokens (at most four) and the price feed are fixed when the contract is created. There is no admin.

## The mandate contract

`mandate` ([contracts/mandate](../contracts/README.md)) is for payments that happen later. A payer approves a **rule** once, and the rule allows exactly the payments it describes.

|                    | Standing order                                                     | Budget for an assistant                                                         |
| ------------------ | ------------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| In words           | "Send Dad 50 dollars every month, five times"                      | "This assistant may pay these two people, at most 20 dollars in any seven days" |
| Made with          | `order`                                                            | `allow`                                                                         |
| Paid with          | `run`. **Anybody** may call it when a payment is due               | `spend`. Only the assistant's key may call it                                   |
| What it fixes      | The person, the token, the amount, the rhythm, how often, the note | The people (at most ten), the token, the limit, the window, the end             |
| Ended by the payer | `stop`, at any moment                                              | `stop`, at any moment                                                           |

**The money stays in the payer's wallet.** The contract only has an allowance on the payer's tokens. Each time the payer approves something, that allowance is _set_ to the sum of what all their rules in this token can still take, and never added to: the amount times the payments left for an order, and the total minus what was spent for a budget.

**A rule names a person, not an address.** An address is a wallet, and people change wallets: an order to an address would go on paying the old one. A rule has the identifier of a number and the mark of the person who holds it. Every payment reads the directory again.

- The same mark: the money goes to the wallet that person has on that day.
- The link has ended: nothing is paid (`Expired`), and the order waits. When the same wallet links the number again, the mark is the same, and the order goes on.
- The number was unlinked: nothing is paid. Linked again, it has another mark.
- Another mark: somebody else has the number now, and nothing is paid (`PersonChanged`).

**The limit of a budget slides.** The contract keeps the payments of the last window as a list of at most 32, adds them up, and refuses one that would go over the limit. A single number that shrinks with time would be cheaper, and would let almost twice the limit through. There is a limit on the whole as well: the limit times the number of windows until the end, rounded to a whole one.

**Nothing runs by itself.** There is no clock on Stellar, so somebody has to call `run` when a payment is due. Anybody may. [The app does it, and so does a public job twice a day](#a-standing-order). A payment that comes late is made once. It can come late until the next one is due. After that it was missed, and it is skipped and not made up for: after a pause, nobody wants three months at once.

**Bounds:** a period of 60 seconds to 160 days, in which an order pays at most once (a payment that was triggered late can be followed directly by the next one), the last payment due at most 160 days ahead (the network keeps an allowance for 180 days), at most ten rules for each payer, notes of at most 64 bytes. Stellar charges for keeping a rule until its last payment, and in advance: an order of three monthly payments cost 0.64 XLM, and running it 0.0012 XLM.

A number inside a shared account cannot be paid from here (`SharedAccount`): a token's `transfer_from` cannot name the customer.

## An example: one gift for each number

[contracts/examples/one-per-number](../contracts/examples/one-per-number/src/lib.rs) is a contract that uses the directory and nothing else of Mergen, as an app of yours would. It gives a fixed amount to whoever shows that a number leads to their wallet, once for each number. It never sees a number.

It counts numbers and not people, and only as well as the attester checks them. That is why the attester is fixed when the contract is created and not named by the caller: anybody can vouch for themselves. It has to be one with a key: the contract for real numbers [does not say that a number has only one identifier](#what-it-does-not-do). So this example gives to made-up numbers. It is on the test network, and [examples/contract-claim](../examples/contract-claim) claims from it.

## Finding a number without showing it

### How an identifier is made

The directory stores identifiers, not numbers. An app works one out with the help of the blind lookup service, which does not learn the number.

1. The app hashes the number to a point on BLS12-381 and multiplies it with a random value. Only that blinded point leaves the device.
2. The service multiplies the point with its secret key and sends it back.
3. The app checks the answer against the service's **public** key and removes its random value. What is left is the **pepper**: 32 bytes that belong to this one number. The identifier is their SHA-256. For a real number [the number itself goes in as well](#why-the-number-is-inside-its-identifier).

An answer that fails the check is never used, and the app never falls back to sending the number. The exact steps, constants and test vectors are in [packages/core](../packages/core/README.md#how-an-identifier-is-derived). An app that already sends numbers somewhere can use `POST /v1/lookup` instead: then the number service sees the number, and keeps nothing.

### Two deployments, two keys

The version of the lookup key is part of every identifier, and the directory writes it on every record. A directory is made for one key. With another one, every number would be looked for in the wrong place.

|                    | `sandbox`                                                                                                                                                          | `demo`                                                                      |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| Who uses it        | `pnpm dev`, the tests, contributors                                                                                                                                | The public site, and the packages when they are given no address            |
| Lookup key         | The **published test key**, version 0. Anybody can compute any identifier                                                                                          | A secret key, version 1. Its public half is in the file                     |
| What it hides      | Nothing                                                                                                                                                            | The numbers, from everybody who only reads the public record                |
| What can be linked | Made-up numbers, and any other with a pretend login                                                                                                                | Made-up numbers, and [a real one](#proving-a-real-number) by whoever has it |
| Which Telegram     | A **pretend one**, whose key is public on purpose ([pretend-telegram.ts](../packages/telegram-proof/src/pretend-telegram.ts)). Anybody can sign any number with it | The real one, with the key that it publishes                                |
| Addresses          | [sandbox.json](../contracts/deployments/sandbox.json)                                                                                                              | [demo.json](../contracts/deployments/demo.json)                             |

Both run the same code: `pnpm chain:verify` builds the contracts from this checkout and compares them with what the network has, byte for byte. Both use the same price feed and the same tokens: XLM, and Circle's test dollar. The demo has one contract more: it goes by the pretend Telegram, for [the practice login](#the-practice-login) and its hundred numbers.

### What this hides, and from whom

- **From the public record:** with a secret key, nobody can turn a list of numbers into identifiers without asking one of our services for each one, and [they answer only so often](#limits-on-callers).
- **From the blind lookup service:** it sees a point that looks random, the address of the caller and the time. It sees no number, no identifier and no result.
- **Not from somebody who knows the number.** They can find the wallet. That is what the product is for.
- **Not from whoever holds the lookup key.** They can work out the identifier of every number there is, and look which ones are on the ledger. For the demo, that is us.
- **Not from Telegram, for a real number.** It can [find out which wallet](#what-it-does-not-do) its user linked.

## The flows

### Link a number

This is how a made-up number is linked. A real one has [a way of its own](#how-a-real-number-is-linked): no voucher, and no number service.

```mermaid
sequenceDiagram
  autonumber
  participant W as Owner's wallet
  participant A as App
  participant N as Number service
  participant B as Blind lookup service
  participant S as Stellar

  A->>N: a number for this wallet, please
  N->>S: is this one free?
  N-->>A: the number, and a voucher
  A->>B: the blinded number
  B-->>A: the blind answer
  Note over A: Works the identifier out itself and checks the voucher
  A->>W: approve the link
  W-->>A: signed
  A->>S: link
  Note over S: Draws the mark, writes the record, opens the line for dollars
  A->>S: read the record back
```

1. `POST /v1/demo/voucher` picks a free made-up number, or takes the one that was asked for. It cannot sign for any other.
2. A **voucher** is the attester's signature under one exact `register` call: this contract, this identifier, this owner, these two times. It is good for about 5 minutes, and useless to anybody who cannot also sign as the owner.
3. The SDK builds the call it expects and requires the signed one to be the same, byte for byte. It also works out the identifier by its own means, so a voucher for another number is never used. (With the sandbox it uses the published test key for that and asks nobody.)
4. `link` on the pay contract registers the number and opens the line for dollars. The owner approves both once and pays the fee. A link of 7 days cost about 0.03 XLM on 17 December 2026 and 0.008 on the 26th: what Stellar asks for storage goes up and down. If any part fails, nothing is kept.
5. The record is read back and never described from memory: only the ledger knows the mark.

When the connection drops after the transaction was sent, the SDK keeps asking for as long as a ledger could still take it. If nobody can say how it ended, the answer is `timeout`, with the number and the transaction. The app then looks that number up before it asks for another.

A wallet that is new to the test network gets free test money first, from Friendbot. A demo number stays linked for 7 days, a real one for 30.

**To keep a number for longer**, the same wallet links it once more: with a new voucher, or for a real number with a new login and a new proof. The mark and `owner_since` stay, so nothing changes for the people who pay it. Only `verified_at` and `expires_at` are new. In the app this is **Keep it longer** on My number. When Telegram answers with another number, the app stops there and changes nothing. After the end the button says **Link it again**, also to somebody who opens their wallet later or on another device. It works as long as nobody else has linked the number. The mark stays then as well, and `owner_since` starts again.

### Pay

```mermaid
sequenceDiagram
  autonumber
  participant P as Payer
  participant A as App
  participant B as Blind lookup service
  participant D as Directory
  participant C as Pay contract
  participant R as Reflector
  participant W as Owner's wallet

  P->>A: types the number
  A->>B: a blinded point
  B-->>A: the blind answer
  A->>D: who has this identifier?
  D-->>A: the wallet, the mark, the dates
  A->>P: three pictures, and whether it is the person from last time
  P->>A: approves one transaction
  A->>C: pay
  C->>D: who has it now?
  C->>R: the price, for a payment in XLM
  C->>W: the money, straight from the payer
```

1. A read is a simulated call: no key, no fee, nothing written.
2. The contract runs once as a simulation before anybody signs, so most refusals show up before the payer is asked.
3. From a wallet's answer, only the signature is used, and only if it is good for exactly the transaction that was built, by the right account, on the right network.
4. The transaction is followed until the network has decided. A payment is never sent again without a new yes from the person. When nobody can say how it ended, the app says so, and does not say "Nothing was sent".
5. Several servers stand behind one address of Stellar's. One of them can be a ledger behind the others, or take half a minute for an answer. So the SDK remembers what it has done itself, and asks again while a server does not know it yet ([sequence.ts](../packages/sdk/src/sequence.ts)). A question that is still open after three seconds is asked again beside the first one, and the first answer counts ([rpc.ts](../packages/sdk/src/rpc.ts)). The signed transaction is sent again in the same way: it is the same one, and a ledger takes it once. When one server refuses it, that counts only once no other one may still have taken it.

In the app, a payment is always typed in dollars, from 1 to 100. It is made in test dollars, or in XLM at the live rate with a margin of 1%. When the number has changed hands since the last payment, the payer has to say that the pictures are right before they can send.

### Move to another wallet

```mermaid
sequenceDiagram
  autonumber
  participant O as Old wallet
  participant A as App
  participant N as New wallet
  participant S as Stellar

  A->>S: the number leads to the old wallet?
  A->>O: approve: this number, to this wallet
  O-->>A: a signed approval
  A->>N: approve the same, and the line for dollars
  N-->>A: a signed transaction
  A->>S: move_link, with both approvals
  Note over S: Same number, same mark, same end date. Another wallet
```

One side signs and sends the transaction. The other signs only an approval of one call, which is good for 120 ledgers, about 10 minutes. The new wallet sends it when the old one can sign such an approval, and the old one sends it otherwise. A key in memory and a passkey wallet can. The app does not ask that of a browser wallet, so it offers no move from one browser wallet to another.

Whatever was signed for the old wallet fails from then on: `to` is not the owner any more. Standing orders and budgets follow the person. The move cost 0.0017 XLM.

### A standing order

```mermaid
sequenceDiagram
  autonumber
  participant P as Payer's wallet
  participant M as Mandate contract
  participant X as Anybody
  participant D as Directory
  participant W as The person's wallet that day

  P->>M: this person, this amount, every month, five times
  M->>D: does the mark fit?
  M->>P: an allowance for exactly that
  Note over P: The money stays here
  X->>M: run, when a payment is due
  M->>D: who has the number now?
  alt the same mark
    M->>W: the money, from the payer's wallet
  else unlinked, or somebody else's number
    M-->>X: refused, and nothing moves
  end
```

In the app, "Repeat every month" on a receipt sets up five payments, 30 days apart, from the wallet the person made there.

**Who starts a payment.** Two things do. Neither can change who is paid or how much, and an order pays at most once in each period, so they pick only the moment inside it.

- **The app**, while the payer's wallet is open in it. It reads the orders once a minute and asks the number service to run the ones that are due (`POST /v1/orders/run`). The service sends the transaction and pays the fee, from an account that is used for nothing else.
- **[A job on GitHub](../.github/workflows/orders.yml)**, twice a day, for every order of the public site. So a payment goes out within a day of its date, also when one run is late or fails. The job runs `pnpm chain:orders demo` ([chain-orders.mjs](../scripts/chain-orders.mjs)), and anybody else can run that too. It needs no secret: a throwaway account with test money from Friendbot pays the fees.

An order's id is a hash, so the job cannot count the orders up. It finds them in the contract's public events. Stellar's RPC server forgets an event after about seven days, and [stellar.expert](https://stellar.expert) keeps all of them, so the job asks both. It asks the contract about each payment before it sends one. It prints counts, reasons and links to the transactions, never a number or an identifier.

**The number has to be linked on that day.** The link of a real number lasts 30 days and that of a demo number 7. So by the day of the next payment it has ended, unless the person [kept the number for longer](#link-a-number). The app reads the number's record together with the order. When a link ends before the payment goes out, or may end within the day that this takes, the receipt and **Activity** say so beforehand. When a payment is due and cannot go out, its row in **Activity** says why: the link has ended, the number is off, somebody else may have it now, or there is too little money in the wallet that pays.

### Turn it off

```mermaid
sequenceDiagram
  autonumber
  participant O as Owner's wallet
  participant D as Directory
  participant C as Pay contract
  participant P as A payment signed earlier

  O->>D: revoke
  Note over D: The record is gone. No service took part
  P->>C: runs now
  C->>D: who has the number?
  D-->>C: nobody
  C-->>P: refused, and nothing moves
```

After an unlink, the app asks two readers whether they still find the number: the number service (`POST /v1/lookup`) and the wallet address service (`POST /address`). It says "Checked just now" when both find nothing. Both are told the number for that. So a person's own number is only looked up the blind way, as every payer's app does it.

`pnpm chain:proof` runs all of this against the test network and prints a link to each step: a link, a payment, a standing order, a move, a payment signed before the move that fails, the order paying the new wallet, an unlink, and a payment signed before the unlink that fails. "Fails" means that a ledger took the transaction and the call in it failed there.

### A wallet that has never heard of Mergen

1. The payer enters `+447700900100*<domain>` as the recipient.
2. The wallet reads `/.well-known/stellar.toml` on that domain and finds the address lookup.
3. It sends `GET /address?q=+447700900100*<domain>&type=name`, as SEP-0002 defines.
4. The wallet address service asks the number service, and answers with the wallet. Every kind of miss gets the same 404.
5. The wallet sends a **plain** payment. Stellar does not look the number up again, so a payment that was prepared before an unlink or a move still goes to the old wallet. Nobody is shown the pictures either.

## Live rates

Prices come from [Reflector](https://reflector.network), a price feed in contracts on Stellar that sets new prices every five minutes.

| What for                                               | Which feed                                                                                 | Who reads it, and when                                                        |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| Is this XLM payment worth the dollars that were shown? | XLM on the **test** network, `CCYO…RN63` (`oracle.prices` in the deployment files)         | The pay contract, inside the payment. Not older than 15 minutes               |
| How much XLM is this many dollars?                     | The same feed                                                                              | The number service, for `GET /v1/rates`, or an app with the SDK's `readPrice` |
| What is that in pesos, lira or euros?                  | Currencies on the **main** network, because the test network's feed has only a few of them | The number service. Only ever shown, as "about". Not older than an hour       |

The number service reads each feed at most every five minutes and shares the answer, because public servers limit how often they can be asked. A price that is missing or too old is left out, and none is made up. Without a rate for XLM, the app does not offer to pay in XLM.

Nothing is sent to the main network for this. Reading is a simulated call.

## Proving a real number

On the test network a person can link their own phone number, and nobody has to take our word for it. [Telegram](https://core.telegram.org/bots/telegram-login) says who has which number, and a contract on Stellar checks that Telegram said it.

Before there was this contract, our number service looked at Telegram's answer and vouched for the number with its key. Everybody had to believe that it had looked. Now a contract looks, and nobody has a key to it. It never gets the answer itself: the number is in there, and everybody can read the ledger. It gets Telegram's signature and a **zero-knowledge proof**, which the person's own device makes. The proof shows that the answer says what it has to say, and shows nothing else that is in it.

Nobody has to give Telegram their number to see all this. On the public site [the practice login](#the-practice-login) does the same with a made-up one.

| Part                                                                                           | What it is                                                                                                                                              |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [circuits/telegram-number](../circuits/telegram-number/src/main.nr)                            | The **circuit**: the rules that a proof shows to be kept, written in Noir ([its README](../circuits/README.md))                                         |
| [packages/telegram-proof](../packages/telegram-proof)                                          | The **prover**: makes the proof, in a browser or in Node. Also the pretend Telegram, for the tests ([its README](../packages/telegram-proof/README.md)) |
| [packages/sdk/src/proof.ts](../packages/sdk/src/proof.ts)                                      | Starts the login, reads the answer on the device, and links                                                                                             |
| [contracts/telegram-attester](../contracts/telegram-attester/src/lib.rs)                       | The **contract** that vouches for real numbers                                                                                                          |
| [contracts/telegram-attester/src/rsa.rs](../contracts/telegram-attester/src/rsa.rs)            | Checks Telegram's signature. Stellar has no function of its own for this kind                                                                           |
| [ultrahonk_soroban_verifier](https://crates.io/crates/ultrahonk_soroban_verifier/0.2.0-beta.1) | The **checker**: decides whether a proof is good. Other people's work, a published Rust library in exactly the version 0.2.0-beta.1                     |

### How a real number is linked

```mermaid
sequenceDiagram
  autonumber
  participant T as Telegram
  participant A as App, on the person's device
  participant B as Blind lookup service
  participant W as Owner's wallet
  participant S as Stellar

  Note over A: Makes a nonce from 16 secret bytes and the wallet's address
  A->>T: log in, with this nonce
  T-->>A: a signed answer with the number and the nonce
  A->>B: the blinded number
  B-->>A: the blind answer
  Note over A: Works the identifier out and makes the proof
  A->>W: approve the link
  W-->>A: signed
  A->>S: link, with Telegram's signature and the proof
  Note over S: The directory asks the contract, and the contract checks both
  A->>S: read the record back
```

1. `startNumberProof` makes the **nonce**, a word that Telegram will sign together with the number. It asks nobody.
2. The app opens Telegram's own window. The person sees what is asked for, and agrees. Telegram hands the page an **id token**: a text that says who signed it, for which bot, when, with which nonce and for which phone number, and an RSA signature under that text (RS256). No script of Telegram's runs in the app. Where the browser opens no window, which an ad blocker can cause, the app shows a link that opens Telegram in a new tab. It then takes the answer by Telegram's origin alone, since it has no window to compare with; an answer for another wallet still fails, because of its nonce.
3. `claimProvenNumber` reads the answer on the device. It stops when the answer is for another bot or another nonce, when it is too old, when it names no number, or when the signature does not fit the key that the contract holds. So no proof is made for nothing.
4. The blind lookup service helps to work the identifier out, and does not learn the number. If the number leads to another wallet already, it ends here.
5. The device makes the proof. A device that cannot do it gets the error `no_proof`. No server does it instead, because that server would see the number.
6. The owner's wallet approves `link` on the pay contract, as for any other number. The directory then asks the attester for its approval. The attester is a contract, so Stellar runs its `__check_auth`, and the evidence stands where a signature would.

Our servers see that somebody fetches the prover's files and asks for a blind answer. They get neither the number nor Telegram's answer.

### What ties an answer to one wallet

```text
tie   = SHA-256( "mergen/telegram-link/v1" ‖ SHA-256(network passphrase) ‖ the contract's address ‖ the owner's address )
nonce = SHA-256( tie ‖ salt ), as 64 small hexadecimal letters
```

Both addresses are the XDR bytes of an `ScVal`, and anybody can ask the contract for `tie(owner)`. The `salt` is 16 random bytes that never leave the device.

- **The tie makes an answer worthless to everybody else.** Another wallet, another network or another contract has another tie, and the nonce in the answer does not fit it.
- **The salt keeps the number from being guessed.** The SHA-256 of the answer is on the ledger. Whoever knew the rest of the answer could put in one phone number after the other until the hash fits. They cannot do it without the nonce, and they cannot work the nonce out without the salt.

### Why the number is inside its identifier

A number has two identifiers. Which one is used depends on who vouches for it:

| Version | How it is made                                                              | Who vouches                                                           |
| ------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| 1       | `SHA-256( "mergen/v1/id" ‖ key version ‖ pepper )`                          | An attester with a key: ours, for made-up numbers, or one of your own |
| 2       | `SHA-256( "mergen/v2/id" ‖ key version ‖ pepper ‖ the number, as 7 bytes )` | The contract, for real numbers                                        |

The **pepper** is what is left of [the blind answer](#how-an-identifier-is-made): 32 bytes that belong to this one number. Nobody can work them out without the lookup service.

The proof does not show where the pepper comes from. That would take arithmetic on another curve inside the circuit, which would make it many times larger. So whoever makes the proof can put in any 32 bytes. In version 1 that would be an attack: anybody can ask for the pepper of anybody's number, put it into the proof about their own login, and link somebody else's number to their own wallet. In version 2 the number that Telegram signed goes in as well. A wrong pepper then gives another identifier for the person's _own_ number, and nobody ever looks for that one.

### What the circuit shows

The proof is about these public values. The contract has every one of them without asking the person who made it:

| Public value | What it is                                    | Where the contract has it from                        |
| ------------ | --------------------------------------------- | ----------------------------------------------------- |
| `signed`     | SHA-256 of the answer: what Telegram signed   | The evidence. Telegram's signature has to fit it      |
| `identifier` | What the directory keeps the number under     | The call that it approves                             |
| `tie`        | One wallet, one network and one contract      | It works this out itself, from the owner in that call |
| `app`        | The Telegram bot that the answer was made for | Its own storage                                       |
| `made_at`    | When Telegram made the answer                 | The evidence. The proof has to fit it                 |

The first three are two numbers each, because 32 bytes can be larger than the field that the proof counts in. That makes eight.

**Private values**, which nobody gets to see: the answer itself, up to 1,792 letters, and its length; where in it each claim stands; the salt; the tie, as bytes; the pepper and the version of its key.

**What it checks:**

1. The SHA-256 of the answer is `signed`, and nothing stands behind the letters that were signed. Otherwise anybody could write a claim of their own there.
2. The answer is read from its one dot on, so the reading cannot start in the middle.
3. It is from Telegram's login (`iss`), for this bot (`aud` is `app`), and from this moment (`iat` is `made_at`).
4. Its nonce is the SHA-256 of the tie and the salt.
5. It has a phone number of 7 to 15 digits that does not begin with a zero. Nowhere does it say that the number is not verified.
6. `identifier` is version 2 of that number's identifier.

A claim is found by its text, such as `"iat":`, with both quotes. That is safe: inside a text of JSON every quote has a backslash before it. So nobody can put a claim into their own name.

### What the contract checks, and in which order

The contract was created with three things that never change: the directory, the bot, and Telegram's public key. When the directory asks for its approval, it checks:

1. **It is one `register` call, of its own directory, with itself as the attester.** Everything else is refused with `NotALink`: deleting a record, moving money, anything.
2. **Telegram's answer is fresh.** At most 15 minutes old, and at most 60 seconds ahead of the ledger's clock (`NotFresh`). Telegram itself writes that its answer is good for 30 seconds (`exp` is `iat` plus 30). The contract does not read `exp`, because making the proof and sending it can take longer than that on a slow device. So for 15 minutes, and not for 30 seconds, it is [the tie](#what-ties-an-answer-to-one-wallet) that makes an answer worthless to another wallet.
3. **The link ends in time.** At most 31 days after the answer (`TooLong`). The SDK asks for 30.
4. **Telegram signed it.** RSA with 2048 bits and SHA-256, under the key that the contract holds (`BadSignature`).
5. **The proof is good** for the values above, which the contract puts together itself (`BadProof`).

The wallet approves the same call on its own. That covers what the proof does not: the customer number inside a shared account, and whether the owner may be found by name lookups. It also means that evidence which somebody copies from the ledger is worth nothing without that wallet.

Anybody can ask the contract for its `config` (the directory, the bot and Telegram's key), for its `circuit` (the SHA-256 of the circuit's key), and to `check` a piece of evidence.

### Whose word counts for which number

A reader has to ask for the right identifier and trust the right attester. One function of the SDK decides both, `vouchingFor` in [deployment.ts](../packages/sdk/src/deployment.ts), and every lookup goes through it. It depends on the `attester` that an app names:

| The number                            | Ours, as in the demo                                                                                               | The contract                | One of your own          |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | --------------------------- | ------------------------ |
| Made up, +44 7700 900 000 to 999      | Our number service, version 1                                                                                      | Nobody. None is found       | That attester, version 1 |
| For practice, +1 212 555 0100 to 0199 | [The practice contract](#the-practice-login) alone, version 2, in an app that names it. Without it, like any other | **The contract**, version 2 | That attester, version 1 |
| Any other                             | **The contract alone**, version 2                                                                                  | **The contract**, version 2 | That attester, version 1 |

- **A record of ours for a real number is not found.** We could still write one into the directory, because anybody can vouch there. Nobody who goes by the rule reads it. That is also true of the real numbers that our service vouched for itself, from 20 December 2026 until the contract took its place: their owners have to link them again.
- **Made-up numbers keep the key.** Nobody has a Telegram account with one, so nobody could prove it.
- **A payment names the attester that the lookup named** (`record.attester`), and the pay contract asks for the same one again. An order or a budget has one attester, so real and made-up numbers do not go into the same one.

### The practice login

To see a number of their own at work, people have to log in to Telegram. Somebody who is only looking around may not want that. For them the public site has a second login, under the button for Telegram. It opens a page of ours, `/practice-login`, which says first of all that it is not Telegram. That page signs an answer as Telegram would, for a made-up number from +1 212 555 0100 to 0199, with the key of the [pretend Telegram](../packages/telegram-proof/src/pretend-telegram.ts). **Everybody knows that key.** All that comes after it is the real thing: the proof on the device, the checks on Stellar, the link and the payments.

A contract of its own goes by that key: `practice` in [demo.json](../contracts/deployments/demo.json). It has the same code as the contract for real numbers, and another key in it.

**Why a key that everybody knows does no harm.** With it, anybody can sign that any number is theirs. The practice contract believes them, so anybody can write a record for anybody's number into the demo's directory. That is nothing new: anybody can be an [attester](#the-directory) and vouch there for whatever they like. What counts is whose word a reader takes. Readers take the word of the practice contract for those hundred numbers and for no other. `vouchingFor` decides it, and the hundred are a fixed pattern in its code: nothing on the ledger, in a login or in the answer of a server can add a number to them.

- **For a real number, nobody asks the practice contract.** The SDK reads what the contract for real numbers has approved, and the pay contract asks for exactly that record again.
- **For the hundred numbers, nobody else is asked.** If the contract for real numbers had a record of one of them too, it would not count. We expect none: they are kept for fiction, and no phone company gives them to anybody.
- **It counts only where it is named,** and only beside the attester that it was set up for. The app of the public site names it, and so does our number service. The packages do not by themselves: by their own rule the hundred numbers are like any others, and lead to nobody. That holds for as long as they read Stellar themselves. Told to ask our number service instead (`attesterUrl` alone), they pass on its answer, and it knows the practice numbers. `isPracticeNumber` tells them apart, and our command line tool says it. How an app of yours names it is in the [README of the SDK](../packages/sdk/README.md#the-practice-login).
- **Everybody is told.** Where a real number says that Telegram has confirmed it, a practice number says that it is one, and that its login was a pretend one. In the app its owner reads that, and so does everybody who looks it up or pays it. A wallet that uses [the standard address lookup](#wallet-address-service) shows no such line, about any number.
- **There are no orders and no budgets for it.** They keep an identifier and not the number, and they pay by it for months. Nobody could see any more that it was a practice number. So the SDK does not make one.
- **A link lasts one day.** A hundred numbers have to do for everybody. So the app looks for one that nobody uses, and has the page start with it. The page's address names only the last two digits: no page of the site or the app ever has a phone number in its address, not even a made-up one.

**The page sends nothing to anybody.** [Its script](../apps/web/src/practice-login.ts) asks no server for anything, and its content security policy would stop a fetch, a beacon or a form. A policy cannot stop everything: a script could still ask for a picture of the same site, or go to another address. What the page signs goes to the page of this site that has opened it, and to no other. It refuses every number but the hundred, so nobody signs their own by mistake, and search engines leave it out. The build looks at what it has made ([vite.complete.ts](../apps/web/vite.complete.ts)): the page is there, it says in all three languages that it is not Telegram, and the key is in the script of that page and in no part of the app.

The sandbox needs neither the page nor the second contract. Its contract for real numbers goes by the pretend key for every number, and that is why the sandbox proves nothing about anybody.

### What it costs

Measured on 23 December 2026, on the test network.

| What                  | How much                                                                                                                                                                                                                                 |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Time on the device    | On a laptop with an M4, 5 to 6 seconds for the proof in Chromium and 6 to 7 in WebKit, the engine of Safari. We have not measured a phone. It runs in one thread: more would need a header that cuts the page off from Telegram's window |
| Memory on the device  | About 310 MB while it runs                                                                                                                                                                                                               |
| Files that it fetches | [About 23 MB](../packages/telegram-proof/README.md#what-a-browser-fetches), once. 16.8 MB of them are the public points                                                                                                                  |
| Work on Stellar       | For one link the network counted 158 million instructions. The transaction had set 165 million aside, 41% of what one may use. One check of a proof alone takes about 81 million in the tests, which run outside the network             |
| Fee                   | About 0.06 XLM, of which 0.05 is rent for the record. The price of storage on testnet moves: earlier on that day it was 0.04, and a day later 0.03                                                                                       |
| Size                  | The proof has 9,536 bytes, the whole transaction 12,092. The network takes 132,096                                                                                                                                                       |
| The circuit           | 210,661 of 262,144 steps                                                                                                                                                                                                                 |
| The contract          | 36,426 bytes                                                                                                                                                                                                                             |

### Who can still cheat, and who cannot any more

**Who still can:**

- **Telegram, and whoever gets its signing key.** It could say that a number belongs to somebody else, and nobody would notice. We took our own word out, not Telegram's. It can also stop answering for our bot, and then nobody can link or renew a real number.
- **Whoever takes over somebody's Telegram account.** They can link the number while it is free. While it is linked, they cannot take it ([why](#what-we-decided-against)).
- **A dishonest page, at the moment of linking.** It could show the person one wallet and ask Telegram for an answer for another, or send the number away. Telegram answers only to the addresses that are registered for our bot, so this would have to be our own page, or somebody who took it over. What the page should do is in this repository. That it does so at that moment is something the person has to believe.
- **Whoever publishes the page and the packages, which is us.** They name the contract whose word counts, and a dishonest version could name another one. Everybody can see which one a version names, and `pnpm chain:verify` shows what is there.
- **A mistake** in the circuit, in the checker or in the contract. It could let a wrong proof through, and then anybody who knows how could link a number that is still free. Nobody outside has checked the circuit, the contract, or the parts of the checker that our proofs go through. **And the curve that the proofs stand on has been called insecure**: [what is known, and what it takes](../SECURITY.md#known-and-not-solved-yet).
- **Everybody who took part in Ignition, together.** The proofs need numbers from this public ceremony, which Aztec held in 2019. They are sound as long as one of its many participants threw their secret away.

**Who cannot any more,** as long as the contract lets no false proof through:

- **We.** No key of ours counts for a real number, and the contract cannot be changed. Our number service has no code left that could sign for one. Only our page could still do harm, at the moment of linking, as described above.
- **A thief with the attester's key.** It counts for made-up numbers only.
- **Anybody with the key of the practice login, which is everybody.** It counts for [a hundred made-up numbers](#the-practice-login) only.
- **A thief with the lookup key.** They can find out which numbers are linked, by trying them. They cannot make a link.
- **Somebody who copies an answer or a proof.** It is for one wallet, on one network, with one contract, and that wallet has to approve.
- **The blind lookup service.** It can refuse to answer, and then a number can neither be linked nor found. A wrong answer does not fit its public key and is thrown away.

### What it does not do

- **It does not hide the wallet from Telegram.** Telegram knows the answer that it signed, and the SHA-256 of that answer is on the ledger. So it can find out which wallet its user linked. Whoever holds the lookup key, which is us, can do that too, by [trying every number](#what-this-hides-and-from-whom). Nobody else can.
- **It does not say that a number has only one identifier.** With a wrong pepper, a person gets another one for their own number, and then one more. That is harmless when somebody pays a number that they know. But a contract that gives something **once for each number** must not take this contract's word: one person could come again and again. Our [example of such a contract](#an-example-one-gift-for-each-number) stays with an attester that has a key and works the identifier out itself.
- **It does not say who has the SIM card today.** It says that a Telegram account had this number a few minutes ago. Numbers change hands, so a real link ends after 30 days, and the person logs in again.
- **It does not free a number early.** A link ends only through its own wallet or with time, so after a lost wallet, or when a number has changed hands, the number stays with the old wallet for up to 31 days, and its new holder cannot take it sooner ([why](#what-we-decided-against)).

### What we decided against

- **A server that reads the answer and vouches for the number.** We had that. It is simpler, it works on every device, and it costs the person nothing. But everybody has to believe whoever runs it, and a stolen key can link any number.
- **An answer that is made for blockchains.** Telegram also signs with EdDSA and ES256K, which a contract can check more easily. It then leaves the phone number out, "since tokens signed with these algorithms may be relayed on-chain". Telegram is right about that: everybody could read the number there. We use an ordinary answer and never put it on the ledger.
- **An answer signed with ES256.** Stellar can check that kind with a function of its own. It would save most of the 24 million instructions for the signature, and nothing of the proof, which takes several times as many. RS256 is Telegram's default, so a bot needs no setting for it.
- **A contract that can end a link.** Telegram's word could also be used to free a number at once when it has a new owner. Then whoever takes over a Telegram account could take the number at once as well, together with the payments to it. So a live link ends only by the wallet that has it, or with time: after 30 days when the SDK made it, and after 31 at most. The price: the new owner of a phone number waits, for up to 31 days.
- **A proof about the lookup key.** It would show that a number has one identifier only. It would also make the circuit many times larger, for something that payments [do not need](#why-the-number-is-inside-its-identifier).

### When Telegram changes its key, or we change the circuit

The contract has one key of Telegram's and one circuit, for good. Whoever could change them could put in a key of their own.

So when Telegram signs with a new key, nobody can link or renew a number with this contract any more. The links that are there go on until they end. A maintainer then writes the new key's name into [settings.mjs](../scripts/lib/settings.mjs) and runs `pnpm chain:deploy demo --only telegram`. That makes a new contract with the key as Telegram publishes it, and the page and the packages have to name it. Links that the old contract approved do not count with the new one: people log in once more. The same is true of a new circuit, and of other proof tools. That has happened once: on 23 December 2026 [newer tools took the place of the first set](../SECURITY.md#known-and-not-solved-yet), and a new contract the place of the first two.

A new circuit is also needed when Telegram writes its answers in another way. The circuit reads them as they are today: without spaces, with the slashes in Telegram's own address escaped, with the time as a bare number, and in at most 1,792 letters. If one of these changes, no device can make a proof, and nobody can link or renew a number until the new contract is there.

### A site of your own

Telegram answers only to the pages that are registered for a bot, and a contract takes the answers for one bot only. So the demo's contract is of use to the demo's page. Another site needs a bot and a contract of its own:

1. Make a new bot in Telegram, with `/newbot` at [@BotFather](https://t.me/BotFather). People see its name and its picture when they are asked for their number.
2. In BotFather's mini app open the bot, then Login Widget, then Switch to OpenID Connect Login. It cannot be switched back.
3. Under Allowed URLs add the site and the page that opens the login, for example `https://example.com` and `https://example.com/app`. BotFather does not take `localhost`.
4. Put the bot's Client ID, a number that is no secret, into [settings.mjs](../scripts/lib/settings.mjs) and run `pnpm chain:deploy demo --only telegram`. Nobody needs the bot's token or its client secret here, so keep them to yourself.

Whoever pays the numbers that are linked there has to name that contract. Our app goes by ours.

### Similar work

- **[zkLogin](https://docs.sui.io/concepts/cryptography/zklogin)** on Sui made the pattern known: a login that somebody else has signed, a nonce that ties it to a key, a salt, and a zero-knowledge proof.
- **[libID](https://github.com/libid-org/libID-circuits)** checks Telegram's RS256 answers in a circuit, for networks like Ethereum. Its proof shows the user's id and name at Telegram. Ours shows neither, and is about the phone number.
- **On Stellar** other projects let a contract go by a login as well. [Zarf](https://docs.zarf.to/developers/zk-stack/) pays email addresses: whoever gets the money proves a login at Google in their browser, and a contract checks that proof. It has been on the main network since August 2026. [Sesame](https://github.com/JayWebtech/sesame) and [LetMeIn](https://github.com/astrorehan/letmein), two other entries of Full Orbit, give people their wallet back with a login at Google or Apple. We know of none that links a phone number this way, and can have missed one. Until 25 December 2026 this place said that we had found no contract that checks the signature of a login. That was wrong.
- **The checker** is [Nethermind's](https://github.com/NethermindEth/rs-soroban-ultrahonk), as the crate [`ultrahonk_soroban_verifier`](https://crates.io/crates/ultrahonk_soroban_verifier/0.2.0-beta.1).

### Check it yourself

| Command                                                  | What it shows                                                                                                                                                                                                 |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm circuit:check`                                     | The circuit in this repository is the one that the contract checks                                                                                                                                            |
| `cd contracts && cargo test -p mergen-telegram-attester` | Two real proofs link a number. Evidence for another wallet, number, bot, contract or network is refused, and so is a changed proof or signature. The RSA check gets all 257 cases of Project Wycheproof right |
| `pnpm chain:telegram`                                    | The whole way on the test network, with the pretend Telegram and throwaway keys                                                                                                                               |
| `pnpm chain:practice`                                    | [The practice login](#the-practice-login) on the public demo: linked, found, paid. The contract for real numbers refuses that login, and a practice record of any other number counts for nobody              |
| `pnpm chain:verify`                                      | The contracts on Stellar are the code in this repository, byte for byte                                                                                                                                       |

The key in the demo's contract is the one that Telegram publishes as `oidc-1` at [oauth.telegram.org](https://oauth.telegram.org/.well-known/jwks.json): ask the contract for its `config`, and compare the 256 bytes.

## The passkey wallet

"Make your wallet" in the app makes a **classic Stellar account** that opens with the person's passkey: Face ID, a fingerprint, or the screen lock. [packages/passkey](../packages/passkey/README.md) does it, and has the details, the list of devices and the security notes.

**How the key comes about.** The browser asks the passkey one fixed question (the `prf` extension of WebAuthn). The passkey answers with 32 secret bytes that only it can make, the same ones every time. HKDF turns them into two unrelated keys: the seed of the account, and a key that seals what the app keeps on the device.

**Why a classic account, and not a contract wallet.** The standard address lookup (SEP-0002) can only name an account (`G…`). So only a classic account can be paid by number from every Stellar wallet. It also needs no service of ours to send its transactions. A contract wallet is made only where this one cannot be ([below](#a-wallet-for-passkeys-that-give-no-secret)).

| Question                | Answer                                                                                                                                                                                                                                                                                                                              |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What is stored          | In `localStorage`, under `wallet`: the name of the passkey, which is not a secret, and one sealed note. No key, in any form                                                                                                                                                                                                         |
| What is in the note     | The number that is linked, its identifier, where it came from, and the mark and wallet of everybody this wallet has paid. AES-256-GCM, bound to the wallet's address                                                                                                                                                                |
| How long the key exists | For one signature. After making or opening the wallet, the app keeps it for up to 90 seconds, so that the steps right after it ask for no second fingerprint                                                                                                                                                                        |
| Why it asks twice       | Some apps make a passkey and then refuse to use it. The wallet is handed over only after the passkey has answered once more, so nobody puts money into an account that is lost already                                                                                                                                              |
| What ends with it       | **Deleting the passkey deletes the wallet.** Nobody can bring it back. The link to the number then ends by itself                                                                                                                                                                                                                   |
| Another device          | Apple's, Google's and other managers copy passkeys to a person's other devices. "I made a wallet here before" on the first screen asks the browser for the ones it has and opens the wallet. The note is not copied, so the person types their number once, and the app takes it only if the record on Stellar leads to this wallet |
| Another address         | A passkey belongs to the web address it was made on, for good. Wallets made on one domain do not open on another                                                                                                                                                                                                                    |

A passkey that gives no secret cannot open such an account. It gets the wallet of the next section, and the person sees no difference. Only where no passkey works at all does the app make a test wallet for the visit: it says so before anything happens when the browser admits it, and after the prompt otherwise.

### A wallet for passkeys that give no secret

Some passkeys can sign and give no secret: those of Windows 10, of Chrome's own profile on a Mac, and most of those in Bitwarden. A contract on Stellar can check their signature. So the same passkey gets a **smart wallet**: a contract (`C…`) that holds the money and obeys this passkey and nothing else. `createPasskeyWallet` ends in `no_prf`, the app loads `@mergenpay/passkey/smart`, and goes on with the passkey that was just made.

The contract's code is OpenZeppelin's smart account, and [smart-account-kit](https://github.com/stellar/smart-account-kit) puts its approvals together. **Nobody outside has audited the kit, and the contract's code is newer than its audit.** [packages/passkey](../packages/passkey/README.md#a-smart-wallet-for-the-other-passkeys) says what is audited and when an app should choose which wallet.

| Question                     | Answer                                                                                                                                                                                                                                 |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| How it is made               | With one call that a test wallet of ours sends and pays for, about 0.06 XLM. The other one puts test money in it once it is there                                                                                                      |
| Where it is                  | The address follows from the passkey's id. So nothing has to be stored, and another device finds it too. It is looked for first, because the same passkey can give a secret there and would then open an empty account                 |
| What is checked before use   | The published code, one single rule, and this passkey as its only signer with its own key: the key it was made with, or a signature it has just made. Not what the contract did before it looked like this                             |
| Who sends and pays the fees  | Our test wallet. The smart wallet only signs an approval of one call, which is good for 120 ledgers, about 10 minutes                                                                                                                  |
| How often it asks            | For every approval. There are no 90 seconds, because the key never leaves the passkey                                                                                                                                                  |
| Who can pay it               | Everybody who uses Mergen. A wallet that takes `name*domain` cannot: the standard has no form for a contract, and the wallet address service answers 404. "Share" therefore gives the number alone                                     |
| Its balance and its payments | Horizon does not know contracts. The balance is asked of the token contracts, and the payments are read from the events of the pay and the mandate contract. Money sent straight to the address is in the balance, and not in the list |
| What seals its note          | The random name the passkey was made with. The passkey hands it only to this site, after it has asked for the person. The app that keeps the passkey could open the note as well                                                       |

Every call is simulated twice. The first time says what the wallet has to approve. The second has the approval in it, because the contract's own check of it is part of the cost.

## Web app

`apps/web` is one single-page app: a small public site and the product. It is built with Vite, React 19, React Router 8, Tailwind CSS 4, shadcn/ui and Motion. [apps/web/README.md](../apps/web/README.md) is the map for somebody who changes it.

### A screen never calls the SDK

```mermaid
flowchart LR
  screen["Screens, in features/"] -- "a press" --> actions["actions.ts"]
  actions -- "an event" --> machine["machine/: a pure reducer"]
  actions -- "starts" --> effects["effects/: one file per flow"]
  effects -- "an event with a real result" --> machine
  machine -- "the new state" --> screen
  effects -- "asks to sign" --> wallets["wallets/: the keys"]
  effects -- "asks" --> sdk["@mergenpay/sdk"]
```

- **The machine** (`src/state/machine`) decides. It is a pure function of the state and an event, in four parts: the person's number, paying, the wallets, and what is read from the network. It never waits, never asks the network and never makes progress up.
- **The effects** (`src/state/effects`) do. Each one calls the SDK and reports what really happened as an event.
- **The wallets** (`src/state/wallets`) hold keys. Nothing secret ever enters the state.
- **The screens** (`src/features`) read the state and call actions, through `useMergen()`.

### Three kinds of wallet

| Kind      | What it is                                                                                                | Where its key is                                                 | After the page is closed |
| --------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ------------------------ |
| `passkey` | Made here, opens with the person's passkey                                                                | Worked out again each time, or in the passkey for a smart wallet | Still there              |
| `own`     | A Stellar wallet the person already has in this browser: Varial (formerly Freighter), Rabet, Hana, OneKey | In that wallet                                                   | Still there              |
| `test`    | Accounts with free test money. One pays, one can hold a number, and one more is made for it to move to    | In memory                                                        | Gone                     |

### The life of a number in the app

```mermaid
stateDiagram-v2
  [*] --> start
  [*] --> locked: a wallet was made on this device
  start --> setup: Start
  start --> locked: I made a wallet here before
  setup --> linked: wallet, number and link are done
  setup --> start: Back, after something failed
  locked --> linked: opened, and the number leads to it, or did until its link ended
  locked --> recall: opened, and this device knows of no number
  recall --> linked: the number typed leads to this wallet, or did until its link ended
  recall --> setup: I do not remember it
  locked --> start: opened without a number, or started again without it
  linked --> keeping: Keep it longer
  keeping --> linked: linked for longer, or not
  linked --> moving: Change wallet
  moving --> linked: moved, or not
  linked --> unlinking: Slide to turn off
  unlinking --> unlinked: turned off
  unlinking --> linked: it did not work
  unlinked --> setup: Get a new number
```

`recall` is a wallet that was opened on a device without its note. The person types their number once, and it counts only when the record on Stellar names this wallet.

`linked` holds a number whose link has ended as well, as long as nobody else has it. The screen then has one thing to do: **Link it again**. The three pictures and the payments that repeat are still there after that. A practice number is not linked again, and neither is one that somebody else has by now: there the button is **Get a new number**, for the same wallet. `start` says so when an earlier number does not lead to the wallet any more.

The three steps on the screen while it is set up (wallet, number, link) tick themselves off when a real result comes back, and never on a timer.

### The life of a payment in the app

```mermaid
stateDiagram-v2
  [*] --> confirm: Continue
  [*] --> outcome: Continue
  confirm --> sending: yes
  sending --> receipt
  sending --> failed
  sending --> outcome
  failed --> confirm: another way
  failed --> sending: Try again
```

- `confirm`: the last look, with the pictures. "Yes" is a press that is held, or the passkey. After the number has changed hands, the payer first has to say that the pictures are right.
- `outcome`: there is nobody to pay. The number is not linked, its link has ended, or it changed while the payment was on its way.
- `failed`: refused, stopped, or no answer. "Another way" is our test wallet, or XLM in the place of dollars.
- Closing the tray ends it from everywhere but `sending`.

### What stays on the device

| Where            | Name            | What                                                                                              |
| ---------------- | --------------- | ------------------------------------------------------------------------------------------------- |
| `localStorage`   | `wallet`        | The passkey's name and the sealed note, once a wallet was made (see [above](#the-passkey-wallet)) |
| `localStorage`   | `unfinished`    | A passkey that has no wallet yet: its name and its public key, until the wallet is made           |
| `localStorage`   | `language`      | `en`, `es` or `tr`, once somebody chose one by hand                                               |
| `localStorage`   | `theme`         | The look, once somebody chose one by hand                                                         |
| `sessionStorage` | `mergen-scroll` | The router's scroll positions                                                                     |

Everything else is in memory. The phone number is never in a URL of the site or the app, a page title, a cookie or a log, and the only copy that outlives the tab is the sealed one. The end-to-end tests look in all of these places.

### Pages and languages

| Path                                     | Page                                                                                                               | Listed by search engines |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------ |
| `/`, `/how-it-works`, `/privacy`         | The site, in English                                                                                               | Yes                      |
| `/es`, `/es/how-it-works`, `/es/privacy` | The site, in Spanish                                                                                               | Yes                      |
| `/tr`, `/tr/how-it-works`, `/tr/privacy` | The site, in Turkish                                                                                               | Yes                      |
| `/app`, `/app/pay`, `/app/activity`      | The app: My number, Pay, Activity                                                                                  | No                       |
| `/pretend-telegram`                      | Stands in for Telegram's window, in `pnpm dev` and in a build for the sandbox. The public site is built without it | No                       |
| `/practice-login`                        | [The practice login](#the-practice-login), in a build for the public site. It says that it is not Telegram         | No                       |
| Anything else                            | Not found, with status 404                                                                                         | No                       |

- **One address for each language on the site, one for all in the app.** A link keeps its language. A visit without one follows the person's own choice, then the browser's languages, then English.
- **Every word is in `src/i18n`**, one folder for each language. The English words decide which entries there are, and a missing one in another language is a compile error. One test ([copy.test.ts](../apps/web/src/i18n/copy.test.ts)) checks every language against the words the interface never uses.
- **English is part of the first script.** The Spanish and the Turkish words are files of their own, and only their readers load them.
- **The two logins of our own are not part of the app.** Each is a small page that its own script draws ([vite.own-page.ts](../apps/web/vite.own-page.ts)), and a build has one of the two. The app opens it in a window, as it opens Telegram's.

### What the server sends

The build writes one HTML file for each page and language ([vite.seo.ts](../apps/web/vite.seo.ts)), and the page is already in it:

- **Its first screen, as text.** The build draws the same routes with the same words ([prerender.tsx](../apps/web/src/prerender.tsx)). So a page can be read before any script has run, on a slow phone, and by a reader that runs none: link previews, search engines, assistants.
- **Its head:** title, description, canonical link, links to the other languages, robots rule and preview tags. They come from one table ([seo.ts](../apps/web/src/lib/seo.ts)), and so do `robots.txt` and `sitemap.xml`.
- **Hints for what it needs next:** the font of its text, and the scripts of that page. Without them the browser finds out about those scripts only when the first one has run. They come after the text, so a slow line brings the page first and the code later.

The app's pages and the not-found page are one file for everybody. They carry their first screen in every language, and the app also the one for somebody who made a wallet here before. A small script at the top of the page picks one before anything is painted. The same script sets the light or dark look, and on the site it sends a Spanish or Turkish reader on to the address in that language.

When the words, the code of the page and the code that moves things are there, React draws the page in one step in the place of that text. It draws it anew and does not take it over (no hydration), so nothing in the text has to survive.

### Loading

Every page is a chunk of its own, and the site's pages carry neither the Stellar SDK nor the app's state. The code that talks to browser wallets, the passkey package and the other languages load when they are needed. What makes [the proof for a real number](#proving-a-real-number), about 23 MB, loads when somebody chooses to link their own.

## HTTP interfaces

All three services send `Access-Control-Allow-Origin: *`, so a page on any site can call them, and `Cache-Control: no-store` on everything but the rates. None of them writes a URL, a body, a number or an identifier to a log.

### Number service

[services/attester](../services/attester/README.md), port 8792 on your machine, `/svc/attester` on the host. Requests, answers and errors in full are in [its README](../services/attester/README.md#endpoints).

| Route                                         | What it does                                                                                                                                                                                                                            |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /health`                                 | Which network, key version, directory and attesters this host works with                                                                                                                                                                |
| `POST /v1/demo/voucher`                       | A voucher for a made-up number: a free one, or the one that is asked for                                                                                                                                                                |
| `POST /v1/lookup`                             | Who a number leads to. The number goes in the body, and this service sees it                                                                                                                                                            |
| `GET /v1/records/:identifier`                 | The same, by identifier. That does not say what kind of number it is, so the service gives a record of its own attester only when the identifier belongs to a made-up number ([whose word counts](#whose-word-counts-for-which-number)) |
| `GET /v1/rates`                               | [Live rates](#live-rates)                                                                                                                                                                                                               |
| `POST /v1/orders/run`                         | Triggers a standing order that is due                                                                                                                                                                                                   |
| `POST /v1/dev/fund`                           | Free test money, for browsers that cannot reach Friendbot                                                                                                                                                                               |
| `POST /v1/demo/claim`, `POST /v1/demo/revoke` | Only with the local stand-in store, on a machine without a contract                                                                                                                                                                     |

By identifier, a record of [the practice contract](#the-practice-login) is given in the same way: only when the identifier belongs to one of the hundred practice numbers.

A lookup answers `{ status, record }`. `status` is `found`, `none`, `expired` or `conflict`:

```ts
type RecordView = {
  identifier: string; // 64 hex characters, never the number
  owner: string; // the wallet to pay (G…, or C… for a smart wallet)
  attester?: string; // who vouches: an account (G…), or a contract that checks a login (C…)
  ownerSince: string; // since when the number leads to this wallet
  mark: number; // the person; picturesOf(mark) gives the three pictures
  markSince: string; // since when this person has the number
  claimedAt: string; // when the attester last vouched for it
  expiresAt: string; // when the link ends
  store: "stellar" | "stand-in"; // where it was read
  identifierMode: "bls" | "bls-test-key" | "hmac-dev"; // "bls-test-key" hides nothing
  source: "demo"; // always this; `attester` says who has checked the number
};
```

### Blind lookup service

[services/pepper](../services/pepper/README.md), port 8793, `/svc/pepper`.

| Route                                         | What it does                                                            |
| --------------------------------------------- | ----------------------------------------------------------------------- |
| `GET /v1/key`, `GET /health`                  | The public half of the key, its version, and whether it is the test key |
| `POST /v1/evaluate` `{ keyVersion, blinded }` | `{ evaluated }`: the same point, multiplied with the secret key         |

It refuses a point that is off the curve, outside the subgroup or the identity.

### Wallet address service

[services/bridge](../services/bridge/README.md), port 8791, `/svc/wallets`, and on the host also at the two paths that wallets ask.

| Route                           | What it does                                                                                                                                        |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /.well-known/stellar.toml` | Where the address lookup is, and for which network                                                                                                  |
| `GET /address?q=…&type=name`    | SEP-0002. On the test network the answer has the memo `TESTNET`, as a warning. For a customer of a shared account it has their number as an id memo |
| `POST /address` `{ q, type }`   | The same question without a number in a URL, for our own app                                                                                        |

It only names accounts (`G…`), because wallets take nothing else from this standard. Every miss is the same answer, byte for byte, so nobody can tell an unknown number from an unlinked one: a 404, and to our app's POST `{ "linked": false }`.

### Limits on callers

Every answer about a number says which wallet it leads to. So the number of answers is what keeps somebody from working through all the phone numbers there are. However a number is asked for, it counts against one allowance: a blind lookup, `POST /v1/lookup` and `GET /v1/records/:identifier`, and `GET /address`, which asks the number service.

| What is asked for           | One client                                | Everybody together |
| --------------------------- | ----------------------------------------- | ------------------ |
| Who a number leads to       | 60 a minute and 2,000 a day               | 6,000 a minute     |
| Live rates                  | 60 a minute                               | No limit           |
| A made-up number            | 30 an hour, and 10 an hour for one wallet | 120 an hour        |
| Triggering a standing order | 12 a minute, and 3 a minute for one order | 60 a minute        |
| Test money                  | 10 an hour                                | No limit           |

The Workers on your machine give one client 100 made-up numbers an hour, because the browser tests ask for more than 30. The addresses of one IPv6 /64 count as one client, and all the clients of one /48 together get what ten clients get ([services/limits](../services/limits/src/index.ts)). A refusal is a 429 with `retryAfter` in seconds; a wallet that asks `GET /address` gets a 503 instead.

The counters are in the memory of each running copy: they start again when it does, and copies do not share them. On the host all three services are one copy. As Workers on your machine they are three, but only two count: the blind lookup service, and the number service, which also counts what the wallet address service asks.

## Packages

| Package                                               | For                                                                  |
| ----------------------------------------------------- | -------------------------------------------------------------------- |
| [`@mergenpay/sdk`](../packages/sdk/README.md)         | Apps. `payPhoneNumber` is the one call most of them need             |
| [`@mergenpay/passkey`](../packages/passkey/README.md) | Apps that want to give people a wallet that opens with a fingerprint |
| [`@mergenpay/cli`](../packages/cli/README.md)         | Terminals: `find` and `pay`                                          |
| [`@mergenpay/mcp`](../packages/mcp/README.md)         | AI assistants, within a budget on Stellar                            |
| [`@mergenpay/core`](../packages/core/README.md)       | The shared rules, without network code                               |

[packages/telegram-proof](../packages/telegram-proof), which makes [the proof for a real number](#proving-a-real-number), is not on npm. It is source code for apps in this repository.

Without an address, the SDK works with the public demo on the test network. Every transaction is for the test network unless the caller names another one. [examples](../examples/README.md) has a small program for each way to use them, and CI installs those from the packed packages for every pull request. Only [real-number](../examples/real-number) runs in this repository alone, because it needs the prover.

## Run it

```sh
pnpm install
pnpm dev
```

`pnpm dev` builds the packages that the app needs, prepares this machine, and starts four processes:

| Process                                       | Port |
| --------------------------------------------- | ---- |
| The web app (Vite)                            | 5173 |
| `services/bridge`, the wallet address service | 8791 |
| `services/attester`, the number service       | 8792 |
| `services/pepper`, the blind lookup service   | 8793 |

- **The browser only calls its own origin.** Vite passes `/svc/wallets`, `/svc/attester` and `/svc/pepper` on to the services. Its proxy logs nothing when one of them is down, because a path can carry a phone number.
- **What the preparation does** ([chain-setup.mjs](../scripts/chain-setup.mjs)): the first time, it makes an attester key for this machine and links the sample number, +44 7700 900 100, under it in the sandbox. It writes `services/attester/.dev.vars` and `apps/web/.env.local`, which git ignores. A key that is there is always kept. Later it only checks that the sample is still linked.
- **Without the test network**, the app still starts. Numbers cannot be linked until `pnpm chain:setup` works. On a machine that has never been prepared, the number service keeps records in a local store that stands in for the contract ([stand-in.ts](../services/attester/src/stand-in.ts)), which the app does not use.

| Command                                 | What it does                                                                                            | Sends transactions                                   |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `pnpm chain:setup`                      | Prepares this machine, as `pnpm dev` does                                                               | Once, and again when the sample has ended            |
| `pnpm chain:proof`                      | [Shows what the contracts promise](#turn-it-off), with links                                            | Yes, with throwaway keys                             |
| `pnpm chain:telegram`                   | Links [a real number](#proving-a-real-number) with a pretend login, and shows what the contract refuses | Yes, with throwaway keys                             |
| `pnpm chain:practice`                   | Shows [the practice login](#the-practice-login) at work, and that its public key does no harm           | Yes, with throwaway keys                             |
| `pnpm chain:verify`                     | Compares the code on Stellar with this checkout                                                         | No                                                   |
| `pnpm circuit:check`                    | Builds the circuit again and compares it with what the contract checks                                  | No                                                   |
| `pnpm chain:keepalive`                  | Extends how long the test network stores the contracts. Needs no key of this project                    | Yes, from a throwaway account                        |
| `pnpm chain:orders`                     | Makes the payments of [standing orders](#a-standing-order) that are due. Needs no key of this project   | Yes, from a throwaway account. None with `--dry`     |
| `pnpm chain:deploy`                     | Puts new contracts on the test network and rewrites a deployment file                                   | Yes, with throwaway keys                             |
| `pnpm mainnet`, `pnpm mainnet:rehearse` | [The main-network launch](../scripts/mainnet/README.md), and its rehearsal on the test network          | On the main network only with a person at a terminal |

## Configuration

Nothing has to be set to run the project. The tables below are for somebody who hosts it, or who points it somewhere else.

### The web app

Read when the site is built ([config.ts](../apps/web/src/lib/config.ts)). The contracts come from the deployment file and cannot be set one by one, because they belong together.

| Name                      | Default                                                        | What it does                                                                                     |
| ------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `VITE_MERGEN_DEPLOYMENT`  | `sandbox`                                                      | `demo` builds for the public site's contracts. Anything else builds for the sandbox              |
| `VITE_DIRECTORY_ATTESTER` | The attester in the deployment file; `pnpm dev` writes its own | Whose records count for made-up numbers. For real ones it is the contract in the deployment file |
| `VITE_ATTESTER_URL`       | `/svc/attester`                                                | The number service                                                                               |
| `VITE_PEPPER_URL`         | `/svc/pepper`                                                  | The blind lookup service. An empty value sends numbers to the number service instead             |
| `VITE_BRIDGE_URL`         | `/svc/wallets`                                                 | The wallet address service                                                                       |
| `VITE_FEDERATION_DOMAIN`  | The page's own domain; `sandbox.localhost` on a local one      | The domain after the `*` in an address                                                           |
| `VITE_RPC_URL`            | `rpcUrl` in the deployment file                                | Soroban RPC                                                                                      |
| `VITE_HORIZON_URL`        | `https://horizon-testnet.stellar.org`                          | Horizon                                                                                          |
| `VITE_FRIENDBOT_URL`      | `https://friendbot.stellar.org`                                | Free test money                                                                                  |
| `VITE_EXPLORER_URL`       | `https://stellar.expert/explorer/testnet`                      | The explorer behind "View on Stellar"                                                            |
| `VITE_SITE_URL`           | `https://mergen-pi.vercel.app`                                 | The site's public address, for canonical links, the sitemap and link previews                    |

The content security policy in [vercel.json](../vercel.json) names the three Stellar servers the app may call. A build that is pointed at others needs them added there.

### The number service

On a developer's machine they are in [wrangler.jsonc](../services/attester/wrangler.jsonc) and `.dev.vars`. A host gives them to all three services at once ([below](#a-host)).

| Name                                  | Default                                                    | What it does                                                                                                                         |
| ------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `ATTESTER_SECRET`                     | empty; `pnpm dev` writes one                               | **Secret.** The attester's key. Signs vouchers for made-up numbers, and one more key is made from it. Never read on the main network |
| `ATTESTER_ADDRESS`                    | empty                                                      | The attester's public address, for a host that only answers lookups                                                                  |
| `DIRECTORY_CONTRACT_ID`               | empty; `pnpm dev` writes the sandbox's                     | The directory                                                                                                                        |
| `MANDATE_CONTRACT_ID`                 | empty; `pnpm dev` writes the sandbox's                     | With it, the service can trigger standing orders                                                                                     |
| `TELEGRAM_ATTESTER`                   | empty; `pnpm dev` writes the sandbox's                     | [The contract that vouches for real numbers](#proving-a-real-number). With it, the attester above counts for made-up numbers only    |
| `PRACTICE_ATTESTER`                   | empty, on a developer's machine too                        | [The practice contract](#the-practice-login). It counts for +1 212 555 0100 to 0199 only, and never on the main network              |
| `LOOKUP_SECRET`, `LOOKUP_KEY_VERSION` | empty: the published test key                              | **Secret.** A lookup key of the host's own, 64 hex characters, and its version from 1                                                |
| `DEMO_TTL_HOURS`                      | `168`                                                      | How long a made-up number stays linked                                                                                               |
| `RPC_URL`                             | `https://soroban-testnet.stellar.org`                      | Soroban RPC                                                                                                                          |
| `RPC_URL_FALLBACK`                    | empty; `https://rpc.lightsail.network` on the main network | Asked when the first one cannot answer within 2.5 seconds                                                                            |
| `FRIENDBOT_URL`                       | `https://friendbot.stellar.org`                            | Where `POST /v1/dev/fund` and the account that runs orders get test money                                                            |
| `MERGEN_NETWORK`                      | empty: the test network                                    | `mainnet` for the main network                                                                                                       |
| `NETWORK_PASSPHRASE`                  | Stellar testnet's                                          | For another test network                                                                                                             |
| `AUTH_V2`                             | `true`                                                     | Signs vouchers in the form that names the attester's address. `false` is the form before protocol 30                                 |
| `IDENTIFIER_MODE`                     | `bls-test-key`                                             | `hmac-dev` is a labelled fallback of the stand-in store                                                                              |
| `SEED_OWNER`, `SEED_AT`               | empty; `pnpm dev` writes them                              | The sample number of the stand-in store                                                                                              |

### The other two services

| Name                                  | Service                | Default                       | What it does                                                               |
| ------------------------------------- | ---------------------- | ----------------------------- | -------------------------------------------------------------------------- |
| `LOOKUP_SECRET`, `LOOKUP_KEY_VERSION` | Blind lookup service   | empty: the published test key | The same two as above. Both services must have the same key                |
| `IDENTIFIER_MODE`                     | Blind lookup service   | `bls-test-key`                | `hmac-dev` switches the blind path off                                     |
| `MERGEN_NETWORK`                      | Both                   | empty: the test network       | `mainnet` needs a lookup key of its own, and leaves the `TESTNET` memo out |
| `FEDERATION_DOMAIN`                   | Wallet address service | `sandbox.localhost`           | The domain it answers for                                                  |
| `PUBLIC_ORIGIN`                       | Wallet address service | `http://localhost:8791`       | Its own address, written into `stellar.toml`                               |
| `ATTESTER_ORIGIN`                     | Wallet address service | `http://localhost:8792`       | The number service, when the service binding is missing                    |

### A host

`MERGEN_DEPLOYMENT` (`sandbox` when it is not set, `demo` on the public site) names a deployment file. The site is built for it, and the services take their contracts from it. If `LOOKUP_SECRET` does not fit the key that the file's directory was made with, every service answers 503. The settings of a host, for both networks, are in [services/hosted/README.md](../services/hosted/README.md#settings).

### The secrets

The demo has two. Neither is ever printed, committed or put on a command line. Neither can link a real number.

| Secret                                 | Where it is                                                   | What somebody could do with it                                                                  |
| -------------------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| The attester's key (`ATTESTER_SECRET`) | `services/attester/.dev.vars`, and the host's secret settings | With made-up numbers, [what a dishonest attester can do](#what-a-dishonest-attester-can-do)     |
| The lookup key (`LOOKUP_SECRET`)       | `services/hosted/.demo.vars`, and the host's secret settings  | Work out which numbers are linked, by trying them. If it is lost, no link can be found any more |

The key of the practice login is not one of them. It is in this repository for everybody to read, and [that does no harm](#the-practice-login).

## Hosting

The site and the three services run on one origin. [vercel.json](../vercel.json) describes it, [api/svc.js](../api/svc.js) is the function, and [services/hosted](../services/hosted/README.md) is the code behind it.

1. The build ([build-all.mjs](../services/hosted/scripts/build-all.mjs)) makes the packages, then the site for the contracts that `MERGEN_DEPLOYMENT` names, then one file with the three services in it. The two secrets are kept out of the site's build. The site's build also makes [the prover's files](../packages/telegram-proof/src/files.ts). 16.8 MB of them come from Aztec's server the first time, and a file with another SHA-256 than expected stops the build.
2. The host serves the site's files. Five paths go to the function: `/svc/attester`, `/svc/pepper`, `/svc/wallets`, `/address` and `/.well-known/stellar.toml`.
3. Every page has a file of its own, so there is no catch-all: an address that is no page gets a real 404.
4. Every answer has a content security policy. Scripts come from the site itself, apart from one inline script that is named by its hash. WebAssembly may run, because the prover needs it; a text may not become a script. `vite preview` sends the same headers, and a test keeps the policy and the code in step. The practice login brings a stricter policy of its own along, in its HTML.

**How it differs from your machine:**

- Records are always on Stellar. There is no stand-in store, and without the attester's key or its address the number service answers 503.
- The wallet address service answers for the domain the request came to.
- The limits on callers are counted in each running copy, and start again with it.
- This code logs nothing, and the platform keeps its own request log. A wallet's `GET /address` has the number in it, because the standard says so, so that log can hold it.

Check a deployment:

```sh
curl -s https://<site>/svc/attester/health                  # the contract, the attester and the key version
MERGEN_ORIGIN=https://<site> pnpm chain:proof               # the proof, against it
E2E_BASE_URL=https://<site> pnpm --filter @mergenpay/web e2e   # the browser tests, against it
```

## On the main network

[scripts/mainnet](../scripts/mainnet/README.md) puts Mergen and one made-up number on Stellar's main network, one step at a time. A maintainer runs it by hand. It ran on 19 December 2026; what it did is in `contracts/deployments/mainnet.json` and in the README.

The launch spent 30.38 XLM for good, nearly all of it on storing the code: 15.69 for the directory and 14.37 for the pay contract. Two days earlier a simulation on the main network, which signs and sends nothing, had named 18.01 and 16.44; the network took less. The tool asks for what the steps need and a margin, 46 XLM that day, and gives back what is left when the deployment is closed.

What is different there:

|                       | Test network                                          | Main network                                                                                                                 |
| --------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Who can link a number | Anybody                                               | Only the maintainers, by hand                                                                                                |
| The attester's key    | On the host, in its secret settings                   | On a maintainer's machine, never on a server                                                                                 |
| The host              | The site, the app and the services                    | Lookups only. No app, no test money, no vouchers                                                                             |
| Real numbers          | [A contract](#proving-a-real-number) vouches for them | None. Nothing there uses proofs: real numbers are [a trial, and not for real money](../SECURITY.md#known-and-not-solved-yet) |
| The address lookup    | Answers with the memo `TESTNET`                       | Answers without a memo                                                                                                       |
| A missing setting     | Some parts answer 503                                 | Everything answers 503. It never falls back to the test network or to the test key                                           |

Only made-up numbers are linked there. The public history keeps every link for good, so a real person's number does not belong in it.

## Limits and known weaknesses

**What the design does not do:**

- **Anybody who knows a number can find the wallet behind it.** That is the purpose, and it stays true.
- **Payments are public.** Stellar shows which wallet paid which, how much, and the note. Somebody who knows a number can see what its wallet receives.
- **Somebody is trusted for numbers that nobody has linked.** For a real number that is Telegram, and [not us](#who-can-still-cheat-and-who-cannot-any-more). For a made-up one it is our attester, which could vouch for the wrong wallet. The contracts allow more attesters, and readers choose.
- **Telegram can find out which wallet its user linked.** It knows the answer that it signed. [Nobody else can](#what-it-does-not-do), except with the lookup key.
- **A login is about a moment.** A number can get a new owner at the phone company while its old link is still live. That is why links end, a real one after 30 days. Until then the new owner cannot link it.
- **A thief with an open wallet can move the number, and the pictures stay.** The payer sees only that the wallet is new.
- **A plain payment is not checked.** A wallet that uses the standard address lookup can still pay an address it looked up before an unlink, and shows no pictures.
- **Three pictures are not a signature.** Two people have the same three with a chance of one in about two million. Code compares the whole mark.

**What this prototype does not do yet:**

- **Nothing of ours is audited**: not the contracts, not the circuit, not the cryptography around them. The checker of the proofs was audited [in an earlier version only](../SECURITY.md#what-is-audited-and-what-is-not).
- **Real numbers are a trial, and not for real money.** Nobody outside has checked their proofs, and the curve under them [has been called insecure](../SECURITY.md#known-and-not-solved-yet).
- **A real number needs a device that can make the proof**, with about 310 MB of memory to spare. There is no other way in. A practice number needs the same.
- **The practice numbers can run out.** There are a hundred. Our page links one for a day, but whoever uses the public key without our page can hold one for up to 31 days, and all hundred if they like. Then nobody else can practise until those links end. Real numbers have nothing to do with it.
- **One server holds the lookup key.** Whoever gets it can work out which numbers are linked, by trying them. Somebody without it can only ask our services about one number after the other. [The limits](#limits-on-callers) make that slow, and not impossible for somebody with many networks.
- **The lookup key cannot be changed.** A new key means a new directory, and every number has to be linked again.
- **Limits on callers are kept in memory**, in each copy of a service. They start again when it restarts.
- **The passkey wallet has one key.** Deleting the passkey deletes the wallet, and there is no second way in.
- **A smart wallet cannot send anything by itself.** Our test wallet does it and pays the fees. With real money an app needs a service for that.
- **Notes about the people a person has paid live on one device.** On another one, everybody is "the first time" again.
- **A standing order waits for somebody to trigger it.** [A job on GitHub](#a-standing-order) looks twice a day, so a payment can be about half a day late, and a whole day when one run is left out. It comes later still when that job, Friendbot or the RPC server is down for longer. Orders in the sandbox have no such job, and a deployment of your own needs one.
- **That job stops when nobody works on this repository.** GitHub switches a schedule off after 60 days without activity. A maintainer has to switch it on again, on the page of the job under Actions. Until then a payment goes out only while its payer has the app open, or when somebody runs `pnpm chain:orders demo`.
- **A monthly payment needs the other person.** They have to keep their number linked, and nothing reminds them of it. The payer sees in the app that a payment waits, and has to tell them.
- **Browser wallets were tested with a stand-in**, and passkeys with Chromium's virtual device. Real extensions and phones have to be tried by hand.
- **Contracts are stored for a limited time.** Somebody has to extend it, which `pnpm chain:keepalive` does. The test network is also reset from time to time. Then everything has to be deployed again, and the examples with other companies have to run again: the landing page links to a payment of theirs ([partners.ts](../apps/web/src/pages/landing/partners.ts)).
- **The contracts cannot be changed.** A fix means new contracts, new addresses, and linking again. So does [a new key of Telegram's](#when-telegram-changes-its-key-or-we-change-the-circuit), for real numbers.
