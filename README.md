# Mergen

[![CI](https://github.com/mericcintosun/mergen/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/mericcintosun/mergen/actions/workflows/ci.yml)
[![Main network](https://github.com/mericcintosun/mergen/actions/workflows/mainnet.yml/badge.svg)](https://github.com/mericcintosun/mergen/actions/workflows/mainnet.yml)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-1e5a47)](LICENSE)
[![Stellar: testnet and mainnet](https://img.shields.io/badge/Stellar-testnet%20%2B%20mainnet-17181a)](#on-stellars-main-network)
[![npm: @mergenpay/sdk](https://img.shields.io/npm/v/%40mergenpay%2Fsdk?label=%40mergenpay%2Fsdk&color=1e5a47)](https://www.npmjs.com/package/@mergenpay/sdk)

**Get paid by phone number, even after you change wallets. Once your number leads to the new wallet, a Mergen payment that was signed for the old one is stopped, and the payer keeps the money.**

![Two phones on Stellar's test network: one pays the other's phone number; the other moves the number to a new wallet, and the next payment arrives there](docs/media/mergen-loop.webp)

<sub>The app in use, with test money and a made-up number. The whole story in a [2:48 film](https://youtu.be/THVFqczpwew).</sub>

A wallet address belongs to a wallet. Change wallets, and everybody who saved the old address pays the wrong place. Paying a phone number instead is a known idea. Mergen adds four things. The newest is the last one, on the test network: for a real number, you do not have to take our word.

1. **You take the number with you.** Your old wallet and your new one approve the move, and nobody else has to. People keep paying the same number.
2. **Every Mergen payment checks the number again at the moment the money moves.** If you moved the number after somebody signed a one-time payment, that payment stops and they keep the money. We tested this on the main network, and [Stellar refused the payment](https://stellar.expert/explorer/public/tx/5e99bae2c22025276e84c7f7845c5ea9746ee7da3d5819795615d74c01087f50). A monthly payment goes to your new wallet instead.
3. **The payer can see when a number has gone to somebody else.** Each owner gets three small pictures, picked at random by Stellar. They stay the same when you change wallets, and a new owner gets different ones.
4. **For a real number, you do not have to take our word.** This is our newest part, and on the test network only. Somebody has to say whose number it is, and could send your money elsewhere. For real numbers that was us. Now Telegram says it, and a contract that nobody can change checks Telegram's signature and a zero-knowledge proof that your own device makes. Linking sends the number neither to that contract nor to us. You still have to trust Telegram, and our page while you link. Nobody outside has audited our contracts, and the curve under these proofs [has been called insecure](SECURITY.md#known-and-not-solved-yet). [How it works, and what is left to trust](#a-real-number-without-our-word).

Other Stellar wallets can pay the number too, with a plain payment: that one goes by our address service, and has [no second check and no pictures](docs/ARCHITECTURE.md#a-wallet-that-has-never-heard-of-mergen).

- **Try it:** [mergen-pi.vercel.app/app](https://mergen-pi.vercel.app/app). One press, a fingerprint, free test money, no sign-up. A card then leads you from a first payment to one that Stellar stops. In English, Spanish and Turkish.
- **See the newest part:** press **Use my own phone number** there (on a phone, scroll down to it). If you would rather not use your own, take the practice login: a made-up number goes the same way.
- **Build with it:** [docs/INTEGRATE.md](docs/INTEGRATE.md). One function call for an app, one crate and one call for a contract, one command and one settings entry for an AI assistant.
- **Run it:** `pnpm install && pnpm dev`, in [How to run](#how-to-run).
- **Check it:** two commands, in [Verify it](#verify-it). Each claim has a file, a test or a transaction next to it.
- **Read it without code:** [docs/GUIDE.md](docs/GUIDE.md), also [in Spanish](docs/GUIDE.es.md) and [in Turkish](docs/GUIDE.tr.md).
- **News:** [@GetMergen](https://x.com/GetMergen) on X.

The app is a working prototype on **Stellar's test network**, with test money. You get a made-up number there, or link your own. Two of its contracts, `directory` and `pay`, also run on [Stellar's main network](#on-stellars-main-network), with real XLM and one made-up number. [What is real, simulated and planned](#what-is-real-simulated-and-planned) lists every part.

## The problem, in one story

Dani is a made-up person with a real problem. Dani edits videos in Medellín for clients abroad, who pay in digital dollars. In March, Dani changes wallets and sends everybody the new address. Two clients update it. The third has the old one saved, and pays it. The address still works, so nothing warns anybody, and the money is in a wallet that Dani has stopped using.

In a 2025 survey of 4,658 people who hold crypto or plan to, 39% said they [receive income in stablecoins](https://cointelegraph.com/news/bvnk-survey-finds-growing-use-of-stablecoins-for-income-and-everyday-payments). One in five of 789 US crypto holders said they had [sent crypto to a wrong address](https://www.kraken.com/learn/crypto-safety-survey). An address cannot say "I have moved". A phone number can.

With Mergen, Dani gives clients a number. In March, Dani moves it to the new wallet. The number stays, the clients change nothing, and the next payment arrives.

**Who it is for:** people who are paid again and again by somebody far away. A freelancer with clients abroad, like Dani. A student whose family sends money every month. They change wallets sooner or later, and the people who pay them should not have to notice.

## What a person can do

| In the app                                                                  | What Stellar does                                                                                                               | Where to look                                                            |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| **Get a number** with one press, and a wallet that opens with a fingerprint | The owner's own transaction writes one record: this number leads to this wallet                                                 | [directory](contracts/directory/src/lib.rs), [passkey](packages/passkey) |
| **Link your own number,** by logging in with Telegram                       | A contract that nobody has a key to checks Telegram's signature, and a proof that does not show the number                      | [telegram-attester](contracts/telegram-attester/src/lib.rs)              |
| **Pay a number** in dollars or XLM, also from Varial, Rabet, Hana or OneKey | The pay contract reads the record again inside the payment, and compares the amount with a live price                           | [pay](contracts/pay/src/lib.rs)                                          |
| **See who it is:** three pictures, the same on both phones                  | It draws a random mark when a person first gets a number. The mark stays when they move it, and is another one for anybody else | [pictures](packages/core/src/pictures.ts)                                |
| **Change wallets, keep the number**                                         | A move needs the old and the new wallet, and nobody else. No service is asked                                                   | [directory](contracts/directory/src/lib.rs)                              |
| **Pay every month**                                                         | A standing order names the person. It pays the wallet they have on that day, and stops when somebody else has the number        | [mandate](contracts/mandate/src/lib.rs)                                  |
| **Turn the number off**                                                     | One transaction by the owner. A payment that was signed before it fails                                                         | [the proof](scripts/chain-proof.mjs)                                     |
| **Come back tomorrow:** the wallet and the number are still there           | The passkey opens the wallet again. The device keeps one note, sealed for that wallet                                           | [device.ts](apps/web/src/state/device.ts)                                |
| **Let an AI assistant pay,** up to a limit (the [MCP server](packages/mcp)) | The limit, the people and the end date are rules of a contract. The money stays in the person's wallet until each payment       | [mandate](contracts/mandate/src/lib.rs)                                  |

## A real number, without our word

For real numbers a contract takes the place of our word. Nobody has a key to it, and nobody can change it.

1. **The person logs in** in Telegram's own window, with a word that their device made for this one wallet (the nonce).
2. **Telegram signs an answer** (an id token, RS256) with the phone number and the nonce in it. Only that device gets it.
3. **The device makes a zero-knowledge proof:** this answer names the number behind this identifier, and was made for this wallet. That took 5 to 7 seconds in a browser on a laptop. No phone has been measured yet.
4. **The contract checks** Telegram's signature and the proof, and that the answer is at most 15 minutes old. It never gets the answer itself. Only then the directory takes the link, for 30 days, because numbers change hands.

**The code:** the [circuit](circuits/telegram-number/src/main.nr) (Noir), the [prover](packages/telegram-proof), the [contract](contracts/telegram-attester/src/lib.rs) with a [checker](https://crates.io/crates/ultrahonk_soroban_verifier/0.2.0-beta.1) by Nethermind, and the [SDK](packages/sdk/src/proof.ts). One link sets 165 million instructions aside (41% of what a transaction may use). It cost 0.06 test XLM on 23 December, and 0.03 a day later: the price of storage moves. The device fetches about 23 MB of files, once.

One recorded run of `pnpm chain:telegram`, with an earlier contract: a number is [linked](https://stellar.expert/explorer/testnet/tx/12293162fa5a1198907e3d0929376817ca0ef604091536ba90f5e6700c93c15e), and somebody else [pays it](https://stellar.expert/explorer/testnet/tx/eadb07fed9d184b349fb6c3e2a07d4adc8ca27e8129bc66f2de774dff25826bf). Everybody can copy the signature and the proof from there. Stellar refused them [for another wallet](https://stellar.expert/explorer/testnet/tx/779da68a9e07f42c95ccf3726e55799ba798e39afa3297bcec55594ce90c36d7), [for another number](https://stellar.expert/explorer/testnet/tx/9f67f39b7d6fce92f58a72eba7b92beb3025010a5395a8bf3cdc59a5d4b7a4d9), [with another signature](https://stellar.expert/explorer/testnet/tx/490112c5b28bbf061f97e5c38448c6d78a7b1307961831d0773994a9f496c841) and [for 90 days](https://stellar.expert/explorer/testnet/tx/c714a22a1b6d08547f6f0177843a2c4e33f861d879731e55caaac2e802a246d5). The present contract has [a link of its own](https://stellar.expert/explorer/testnet/tx/5255ba229f11dc7b5100585e8b11b0de2b54813a67cc7b22068e8098339e9474). `pnpm circuit:check` shows that the circuit in this repository is the one that it checks.

Those runs have a pretend Telegram. Before this went public, one of us went the whole way with the real one, on 23 December 2026: Telegram's own answer, a proof made on a laptop, and a link that the contract of the public site took. The wallet was a new one for this trial, and the link was turned off right after.

**See it without your own number.** On [the public site](https://mergen-pi.vercel.app/app), press **Use my own phone number** and make a wallet. Under the button for Telegram there is then a practice login: a page of ours, which says that it is not Telegram and takes the made-up numbers +1 212 555 0100 to 0199 only. All that comes after it is real: the proof on your device, the check on Stellar, the link and the payments. That page signs with a key that everybody knows, for a second contract with the same code. So no reader of ours takes the word of that contract for any number but those hundred, and the packages do so only when they are told to ([why that does no harm](docs/ARCHITECTURE.md#the-practice-login)). One recorded run of `pnpm chain:practice` on the contracts of the public site: a practice number is [linked](https://stellar.expert/explorer/testnet/tx/dc84e674e04e2f8cef70deddef41d29488c5804cdb602500170ac4a1592d5f3f) and [paid](https://stellar.expert/explorer/testnet/tx/b56130e9a2cc0d0cddf67e3520dab79bbb3aa55829c1e55e970f145eeda1b8a7), and the contract for real numbers [refuses the same login](https://stellar.expert/explorer/testnet/tx/43aa4e300fc2ce5224634296e44e6ef31aea5c8a8f581dcb8667d420d1d413d9).

**What is left to trust, and what to know:**

- **Telegram** says who has which number. We took our own word out, not Telegram's. It can also find out which wallet its user linked. So can whoever knows the number, by looking it up. Everybody else would have to try one number after the other, and that is quick only with our lookup key.
- **Our page** has to be honest at the moment of linking. It could have the answer made for another wallet.
- **The curve under the proofs has been called insecure.** In December 2026 the Ethereum Foundation warned that BN254 "should now be treated as insecure". Nobody has shown a break in public. The proofs we use exist on this curve only, so leaving it means another proof system. A false proof could link somebody else's number. [What is known](SECURITY.md#known-and-not-solved-yet).
- **Nobody outside has checked** our circuit, our contract, or the parts of the checker that our proofs go through: its audit covers an earlier version. So all of this is a trial, and not for real money.
- **Our blind lookup service** can still refuse to answer. It cannot give a wrong answer unnoticed, and it never sees a number.
- **One number can have several identifiers.** That is harmless for a payment. A contract that gives something once for each number must not take this contract's word.
- **A new key at Telegram** takes a new contract, and the links have to be made again.

The whole design, what we decided against, and similar work by others: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#proving-a-real-number).

## How it differs

Paying a name or a number is not new. Each way is good at something:

|                                 | A wallet address           | A name on Stellar, like `dani.xlm` or `dani*example.com`                                             | A user name in one app   | A payment link            | A number with Mergen                                                              |
| ------------------------------- | -------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------ | ------------------------- | --------------------------------------------------------------------------------- |
| Who can pay it                  | Any Stellar wallet         | Wallets and apps that look such names up                                                             | People who use that app  | Whoever made it, once     | Many Stellar wallets, in the app or directly                                      |
| When the person changes wallets | Payments go to the old one | They point the name at the new one. A plain payment that is already signed still goes to the old one | It stays inside that app | Every link is one payment | It moves with them. A Mergen payment that is already signed for the old one stops |
| Can the payer tell who it is    | No                         | By the name                                                                                          | By the name              | No                        | By three pictures, which the person cannot choose                                 |
| Can the person switch it off    | No                         | Depends on who keeps the names                                                                       | Depends on the app       | Until it is opened        | At once, without asking anybody                                                   |
| Best for                        | Moving your own money      | A name to show in public                                                                             | Friends in the same app  | Somebody without a wallet | Being paid again and again                                                        |

It builds on earlier work: Stellar's standard for `name*domain` addresses ([SEP-0002](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0002.md)), the `.xlm` names of [Soroban Domains](https://sorobandomains.org), wallets that let their own users pay a phone number, and Celo's [ODIS](https://docs.celo.org/build/tools/libraries-sdks/contractkit/odis) and [Social Connect](https://github.com/celo-org/Social-Connect), whose blind lookup ours follows. [zkLogin](https://docs.sui.io/concepts/cryptography/zklogin) and [libID](https://github.com/libid-org/libID-circuits) prove a login in the way that ours does. What Mergen adds is the person behind the number: a mark that the network draws, a move that needs no service, and payments and permissions that name a person instead of an address. On Stellar, other projects let a contract go by a login too: [Zarf](https://docs.zarf.to/) pays email addresses that way. We know of none that does it for a phone number.

## How it uses Stellar

| Building block                                                 | What it does here                                                                                                                                                       | File                                                                              |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Four Soroban contracts, none of them with an admin             | `directory` keeps the records, `pay` pays them, `mandate` holds standing orders and limits, `telegram-attester` vouches for real numbers. Nobody can replace their code | [contracts](contracts)                                                            |
| Authorization by two parties in one transaction                | A link needs the owner and whoever vouches. A move needs the old wallet and the new one                                                                                 | [directory](contracts/directory/src/lib.rs)                                       |
| A contract that approves (`__check_auth`), and BN254           | Telegram's signature and a zero-knowledge proof stand where a signature with a key would                                                                                | [telegram-attester](contracts/telegram-attester/src/lib.rs)                       |
| The network's own randomness                                   | Draws the mark of a person                                                                                                                                              | [directory](contracts/directory/src/lib.rs)                                       |
| [Reflector](https://reflector.network)'s price feed (SEP-0040) | Inside a payment, the pay contract compares the XLM with the dollars that the payer typed. More than 1% off, or a price older than 15 minutes: nothing is paid          | [pay](contracts/pay/src/lib.rs)                                                   |
| Token contracts and `approve`                                  | XLM and Circle's test dollar. A standing order takes each payment from the payer's own wallet; no contract holds the money                                              | [mandate](contracts/mandate/src/lib.rs)                                           |
| Passkeys                                                       | A wallet that opens with a fingerprint and is a classic account, so that every other wallet can pay it                                                                  | [passkey](packages/passkey)                                                       |
| [Smart wallets](https://github.com/stellar/smart-account-kit)  | The same wallet where a passkey gives no secret: OpenZeppelin's smart account, a contract that checks the passkey's signature                                           | [passkey/smart](packages/passkey/README.md#a-smart-wallet-for-the-other-passkeys) |
| [Stellar Wallets Kit](https://stellarwalletskit.dev)           | Link, pay, move and turn off with the wallet somebody already has                                                                                                       | [kit.ts](apps/web/src/state/wallets/kit.ts)                                       |
| Federation (SEP-0002)                                          | A wallet that sends to `name*domain` pays a number as it is. By its code, [Varial](docs/INTEGRATE.md#a-wallet-that-takes-namedomain), once Freighter, does              | [bridge](services/bridge)                                                         |
| BLS12-381                                                      | The blind lookup: the service that helps to find a record does not learn the number                                                                                     | [core](packages/core)                                                             |

## How to run

You need Node 24 or newer and pnpm, and nothing else: no account, no key, no money of yours, and no environment variable.

```sh
git clone https://github.com/mericcintosun/mergen && cd mergen
pnpm install
pnpm dev
```

Open http://localhost:5173/app and press **Start**. The first run prepares this machine on Stellar's test network and takes a little longer. A card in the app then offers six things to try, and ticks each one only when a real result came back: link a number, get paid, change wallets, get paid in the new wallet while Stellar stops a payment that was approved for the old one, turn the number off, and try to pay it after that. **Use my own phone number** works there without an account: a page stands in for Telegram and takes made-up numbers only.

Without installing anything, the same app runs at [mergen-pi.vercel.app/app](https://mergen-pi.vercel.app/app). There, your own number goes through the real Telegram, and a practice login is under that button for those who only want to look. Most other commands are in [AGENTS.md](AGENTS.md#commands).

## Verify it

Nothing here needs an account, a key or money of yours either.

### 1. See what Stellar refuses

With `pnpm dev` still running:

```sh
pnpm chain:proof
```

[The script](scripts/chain-proof.mjs) uses the code of the app with new throwaway keys, and prints a link for every transaction. It ends with an error unless all of this is true on the network:

| What happens                                                  | Result              | One recorded run                                                                                                               |
| ------------------------------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| The number moves to another wallet, and the pictures stay     | Successful          | [`90747978…ea42`](https://stellar.expert/explorer/testnet/tx/90747978362ff7b408795ce1a2e7e1d906477c2910915e392a57eaf76a61ea42) |
| A payment signed **before** the move is sent after it         | **Failed**          | [`ba21ea68…f800`](https://stellar.expert/explorer/testnet/tx/ba21ea686212c6f4793ff3fde06efaa4b792a9d010c10833345285d0317af800) |
| A standing order that is older than the move is due           | Pays the new wallet | [`59063fa0…eb1a`](https://stellar.expert/explorer/testnet/tx/59063fa0b52f863d57a07a6aa3ba5935e5f57d7f5067ef7a423c213ececfeb1a) |
| A payment signed **before** the number was turned off is sent | **Failed**          | [`46dfeb29…bd94`](https://stellar.expert/explorer/testnet/tx/46dfeb291b39ef9e0fa624c1120a696074a938d39a8e6e53a8c1120a9913bd94) |

The same proof runs against the public site: `MERGEN_ORIGIN=https://mergen-pi.vercel.app pnpm chain:proof`. On Windows, set `MERGEN_ORIGIN` first, in the way of your shell.

**When does a signed payment ever wait?** When a company's account needs two signatures, for example: one person signs on Monday, and the other one on Wednesday. If the supplier moves the number to a new wallet on Tuesday, an ordinary payment still goes to the old one, and a payment with Mergen stops. [examples/two-approvals](examples/two-approvals) has both in one run. In a recorded one the ordinary payment [went through](https://stellar.expert/explorer/testnet/tx/4cc1bfe13cf1bf29e5e56194bd82a1823d0823c33584fa131dba71ac5545509d), and the other one was [refused](https://stellar.expert/explorer/testnet/tx/f2b92d9c5760c91c9334b2b191508ecf481e3de7f8e312f944535c0fdaeb4cc4). Two that we let wait for 63 hours, signed on 24 December and sent on the 26th, ended the same way: [the ordinary one](https://stellar.expert/explorer/testnet/tx/0b28392f11de5fd2e765ee629661bef4a0afdec0fee486f6fccf8656c3707e18) is in the old wallet, and [the other one](https://stellar.expert/explorer/testnet/tx/557e6969d0dc531bd22497cbb8e2c1009461650374878aaf5f584d175d7c5281) was refused. The example needs no `pnpm dev`: `node examples/run.mjs two-approvals`.

### 2. The code on Stellar is this code

```sh
pnpm chain:verify
```

It builds the contracts from this checkout and compares their SHA-256 with what the network holds, for both test deployments and the main network. That needs Rust and the Stellar CLI, and a Mac with Apple silicon, on which they were built: on Linux some come out with other bytes of the same size, and the script says which. [CI](.github/workflows/ci.yml) makes the comparison on such a Mac for every pull request and every push to main.

### More checks

Stop `pnpm dev` first. Some of these build the packages again, and the app that it serves would load anew each time.

| Claim                                                                                                                    | How to check it                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| The contracts do what they say, also when somebody cheats                                                                | `cd contracts && cargo test`                                                                                                     |
| The app, the services and the packages pass their tests                                                                  | `pnpm test`                                                                                                                      |
| In a browser on the test network: the whole journey, a wallet that survives closing the page, and no number or key leaks | `pnpm --filter @mergenpay/web exec playwright install chromium` once, then `pnpm --filter @mergenpay/web e2e` (about 20 minutes) |
| The first program of the integration guide runs as printed                                                               | `node examples/run.mjs quickstart`                                                                                               |
| The practice login has a key that everybody knows. It counts for its hundred made-up numbers and for no other            | `pnpm chain:practice` (about a minute, with the contracts of the public site)                                                    |
| A wallet can look a number up in the standard way                                                                        | `curl -s 'https://mergen-pi.vercel.app/address?q=%2B447700900100*mergen-pi.vercel.app&type=name'`                                |
| Types, lint and formatting are clean, and on 24 December no dependency had a known vulnerability                         | `pnpm typecheck && pnpm lint && pnpm exec prettier --check . && pnpm audit`                                                      |

## On Stellar's test network

The same code is there twice ([contracts/deployments](contracts/deployments)). The public site uses `demo`, with a secret lookup key and the real Telegram. `pnpm dev`, the tests and contributors use `sandbox`, with a published lookup key, which hides nothing, and a pretend Telegram.

| Contract            | Demo                                                                                                                          | Sandbox                                                                                                                       |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `directory`         | [`CAYS7RJY…C2ZZP`](https://stellar.expert/explorer/testnet/contract/CAYS7RJY5DZUD2HOCENVGOPHNY6HNMEA6LQJDJOOPD72XOX4RVOC2ZZP) | [`CCRHZCUZ…BQA3H`](https://stellar.expert/explorer/testnet/contract/CCRHZCUZCWW3DNSWSDAWPCJXPYHUSCLWOZCGQP5VVKAUMKMACGWBQA3H) |
| `pay`               | [`CC5SE2YC…G6SJA`](https://stellar.expert/explorer/testnet/contract/CC5SE2YCUM22JPMCK6Q26RYWRGCDRXTWGZOUEE2GOIIQFYDYCPMG6SJA) | [`CCCYDQJA…76ZSX`](https://stellar.expert/explorer/testnet/contract/CCCYDQJAD2ASYR5LDYQJWHFNWIIWAMBNXJCMNBUYUJCTKA2Q73D76ZSX) |
| `mandate`           | [`CBW7KNQK…XRAD6`](https://stellar.expert/explorer/testnet/contract/CBW7KNQKOINWN42LY53T7Z3ZQF5ARDYPMMOFXCP7LSSXHSZJ55OXRAD6) | [`CB5EKXQS…NYJUM`](https://stellar.expert/explorer/testnet/contract/CB5EKXQSJCD2F3CLCQDZKLVWERCUV2AFY6CFDXMQKDSE2OLGYOPNYJUM) |
| `telegram-attester` | [`CANRMO3V…KP73Z`](https://stellar.expert/explorer/testnet/contract/CANRMO3V424M4JO2TXWJSSIQFP7F2DE6IABME7B6S7HM4LJ4SC3KP73Z) | [`CBMBFHZ2…6NPVO`](https://stellar.expert/explorer/testnet/contract/CBMBFHZ23LKCG2OVP4G4DHXOWQ3MYXDJS5ANADNCVX3ITKWOK6G6NPVO) |
| the practice login  | [`CD7MIKHB…WMJHT`](https://stellar.expert/explorer/testnet/contract/CD7MIKHBJF2KURSWNCKZ7A7Z4VNWY5IKUCTJAQWC2VVWN6RK5WKWMJHT) | None. A pretend Telegram stands in for every number there                                                                     |
| `one-per-number`    | [`CCFAR7KD…VFZVY`](https://stellar.expert/explorer/testnet/contract/CCFAR7KDAY6UNHH6QMPK6GTOYW3EOX6LU24P6Z6PUGZ66ZQFJ36VFZVY) | [`CDTOVZJZ…VQXB5`](https://stellar.expert/explorer/testnet/contract/CDTOVZJZLIRZIQLHX63PVWTHWSXY3ELNCDC7EHME3COHL3MOVUUVQXB5) |

The practice login has the code of `telegram-attester` once more, with [a key that everybody knows](docs/ARCHITECTURE.md#the-practice-login). `one-per-number` is an example of another contract that uses the directory. None of them has an admin, so nobody can replace their code. The sample number **+44 7700 900 100** is linked until 18 March 2027, so there is somebody to pay.

## On Stellar's main network

Since 19 December 2026, 23:36 UTC, the same `directory` and `pay` code runs on Stellar's main network, with real XLM. One made-up number is linked there, **+44 7700 900 900**, and a wallet that takes `name*domain` pays it as `+447700900900*mergenpay.vercel.app`. The site and the app stay on the test network.

| Contract    | Main network                                                                                                                 |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `directory` | [`CCPDNHLR…MUNNY`](https://stellar.expert/explorer/public/contract/CCPDNHLRSAS4GXSDOUEGOWJJSBNBRQYFEW3OF2JIT74554OWVI7MUNNY) |
| `pay`       | [`CCYJZVMD…ZFDWP`](https://stellar.expert/explorer/public/contract/CCYJZVMD4UFB65O6NRDBS4Z6N6MII2C2MVTCXLDGN5644H4DZQJZFDWP) |

What happened there, each one a transaction on the main network:

| What happens                                                                     | Result     | Transaction                                                                                                                   |
| -------------------------------------------------------------------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------- |
| +44 7700 900 900 is linked, and Stellar draws its pictures: cake, cherry, cherry | Successful | [`a2756737…2d36`](https://stellar.expert/explorer/public/tx/a2756737b86e8dbcef713c05c169db547c099044392fc211ef096ddc55a42d36) |
| An ordinary wallet pays `+447700900900*mergenpay.vercel.app` 6 XLM               | Successful | [`a77f377e…9137`](https://stellar.expert/explorer/public/tx/a77f377eb051937a8bc4db49c7674aef8356d37ec1e3a7cd973f43a5c7559137) |
| A second made-up number moves to another wallet                                  | Successful | [`7f3111ea…80ea`](https://stellar.expert/explorer/public/tx/7f3111ea24fd793b685bd2742eb8e35eef10d68324a94c3f01306155183f80ea) |
| A payment signed **before** the move is sent after it                            | **Failed** | [`5e99bae2…7f50`](https://stellar.expert/explorer/public/tx/5e99bae2c22025276e84c7f7845c5ea9746ee7da3d5819795615d74c01087f50) |
| The number is turned off                                                         | Successful | [`17992e67…27d0`](https://stellar.expert/explorer/public/tx/17992e67e27f82daafb79315d1130351958db15b3e9b0f0df7a0827237bf27d0) |
| A payment signed **before** it was turned off is sent                            | **Failed** | [`5cf38f38…b1f7`](https://stellar.expert/explorer/public/tx/5cf38f38b341a146525377f43535afc4355ffa341035674e167c3c129affb1f7) |

All of it is in [contracts/deployments/mainnet.json](contracts/deployments/mainnet.json). `pnpm mainnet:check` reads it again from the main network, without any key, and a scheduled workflow does so several times a day.

## How it works

```mermaid
flowchart LR
  app["Mergen app"]
  wallet["Any wallet that takes name*domain"]
  other["Your app, contract or assistant"]

  subgraph services["Three small services"]
    numbers["Number service"]
    blind["Blind lookup"]
    addresses["Address service"]
  end

  subgraph stellar["Stellar"]
    directory["directory"]
    pay["pay"]
    mandate["mandate"]
    attester["telegram-attester"]
    feed["Reflector price feed"]
  end

  app -- "a voucher for a made-up number" --> numbers
  app -- "a blinded point" --> blind
  other -- "a blinded point" --> blind
  wallet -- "SEP-0002" --> addresses --> numbers
  app -- "link, move, turn off" --> directory
  app --> pay
  other --> pay
  other --> mandate
  app -- "every month" --> mandate
  pay -- "inside the payment" --> directory
  pay -- "inside the payment" --> feed
  mandate -- "inside the payment" --> directory
  directory -- "for a real number" --> attester
  feed ~~~ room[" "]
  style room fill:none,stroke:none
```

1. **Link.** Our number service vouches for a made-up number, and [a contract](#a-real-number-without-our-word) for a real one. The owner's own transaction writes the record: an identifier instead of the number, and a mark that the network draws.
2. **Look up.** The app works the identifier out with a blind evaluation, so the service that helps does not learn the number, and reads the record from Stellar.
3. **Pay.** The pay contract reads the record again in the same step that moves the money. If it has changed since the payer looked, nothing moves.
4. **Move and turn off.** Between the owner's wallets and Stellar. No service can refuse or delay it.

Every function, the sequence of each flow, who sees what, and the known weaknesses are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## For developers

```sh
npx @mergenpay/cli find +447700900100   # no install: looks the sample number up
npm install @mergenpay/sdk @stellar/stellar-sdk
```

```js
import { payPhoneNumber } from "@mergenpay/sdk";

const result = await payPhoneNumber({
  number: "+447700900100",
  dollars: "5",
  asset: "XLM",
  from: address, // the account that pays
  signTransaction, // its wallet, as in SEP-43
  confirm: ({ record, person }) => askThePayer(record.mark, person),
});
```

| Package                                     | What it is                                                                        |
| ------------------------------------------- | --------------------------------------------------------------------------------- |
| [`@mergenpay/sdk`](packages/sdk)            | Pay, look up, link, move and unlink a number; standing orders and budgets         |
| [`@mergenpay/core`](packages/core)          | Number formats, the blind lookup, identifiers and the three pictures              |
| [`@mergenpay/passkey`](packages/passkey)    | A Stellar wallet that opens with a passkey                                        |
| [`@mergenpay/cli`](packages/cli)            | Find and pay a number from a terminal                                             |
| [`@mergenpay/mcp`](packages/mcp)            | Lets an AI assistant pay the people you name, up to a limit that Stellar enforces |
| [`telegram-proof`](packages/telegram-proof) | Makes the proof for a real number. Not on npm                                     |
| [`mergen-interface`](contracts/interface)   | The types and the client for other contracts, as a Rust crate                     |

[docs/INTEGRATE.md](docs/INTEGRATE.md) starts with a payment in 60 seconds. [Twelve examples](examples) show it in use. Nine run as they are, one of them in Python without any package of ours. One [links a real number](examples/real-number) with a pretend login, and runs in this repository only. Two need a sandbox key of another company.

The five packages on npm are published from this repository by a [workflow](.github/workflows/release.yml), without a stored token, and npm shows on each package's page which commit and which run built it (since 0.2.1). Real numbers need version 0.3.0 or newer.

## What is real, simulated and planned

| Part                                                           | Status                                                                                                                                                                                                                                                                                                               |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Links, payments, moves, standing orders, limits, turning off   | **Real** transactions on Stellar's test network                                                                                                                                                                                                                                                                      |
| Money                                                          | **Test money**: the test network's XLM and Circle's test dollar. It has no value                                                                                                                                                                                                                                     |
| Phone numbers                                                  | **Made up**, from +44 7700 900 000 to 999, a range reserved for fiction. Or a person's **own**, which they prove with Telegram, on the test network only                                                                                                                                                             |
| Who vouches for a number                                       | For a real one **a contract,** by Telegram's signature and a proof from the person's device. Our tests of that use a **pretend Telegram** and made-up numbers; with the real one, one of us tried it before it went public. For a made-up number **our service,** with its key. Every reader chooses whom to believe |
| The practice login on the public site                          | **Simulated:** a page of ours stands in for Telegram, for the made-up numbers +1 212 555 0100 to 0199 only. All that comes after it is **real:** the proof, the check, the link and the payments. Such a link proves nothing about anybody, and the app says so to its owner and to whoever pays it                  |
| Exchange rates                                                 | **Real**, from Reflector's feeds on Stellar                                                                                                                                                                                                                                                                          |
| Wallets that open with a fingerprint                           | **Real**, and new: nobody outside has audited them. A deleted passkey is a lost wallet                                                                                                                                                                                                                               |
| Hiding the number                                              | **Real** on the public site, with a secret lookup key. We hold it, so we could work out which numbers are linked. The sandbox uses a published test key, which hides nothing                                                                                                                                         |
| Starting a payment that is due                                 | A [job](.github/workflows/orders.yml) that needs no secret does it twice a day, for every order of the public site. The app also does it for the wallet that is open in it. Anybody may: the contract decides whether it is due                                                                                      |
| Limits on how often somebody may ask                           | **Simple**: counted in memory, for each running copy of a service                                                                                                                                                                                                                                                    |
| Security review                                                | **None** from outside for anything that we wrote. The checker of the proofs is audited in an earlier version only, without the parts that our proofs go through ([details](SECURITY.md#what-is-audited-and-what-is-not))                                                                                             |
| Stellar's main network                                         | **Live** since 19 December 2026, with `directory`, `pay` and one made-up number ([details](#on-stellars-main-network)). The site, the app, `mandate` and real numbers stay on the test network                                                                                                                       |
| Paying numbers from a custody wallet, with Fystack             | **Real** payments on the test network, from a wallet in Fystack's sandbox ([example](examples/fystack-payout)). They skip the pay contract, so the example checks each number itself, right before the payment and while it waits                                                                                    |
| Spending at a shop's QR code, with Gaian                       | **Real** payment to Gaian on the test network, and Gaian's sandbox found it there and completed the order ([example](examples/gaian-qr)). The shop's money and the identity check are **simulated**, and that payment skips the pay contract                                                                         |
| More attesters, and a lookup key split between several parties | **Planned**                                                                                                                                                                                                                                                                                                          |

## Privacy, in short

- A phone number is never written to Stellar, and our app never puts it in an address, a page title or a log. A wallet that pays `name*domain` asks with the number in the address, because the standard says so, and our host's log can hold that.
- Wallets, amounts, notes and the mark of a person are public, like everything on Stellar. The history of the network keeps a link after it was turned off.
- The device keeps the id of the wallet's passkey and one sealed note. Only that wallet can open the note.
- When a person links their own number, no server of ours gets it. Telegram has it already, and can find out which wallet it leads to.
- Whoever knows a number can look it up and see which wallet it leads to. That is what it is for.

More in plain words on [the privacy page](https://mergen-pi.vercel.app/privacy), and in detail in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Where things are

| Folder                 | What is in it                                                                                              |
| ---------------------- | ---------------------------------------------------------------------------------------------------------- |
| [apps/web](apps/web)   | The site and the app (Vite, React, shadcn/ui, Motion), in three languages                                  |
| [contracts](contracts) | `directory`, `pay`, `mandate`, `telegram-attester`, the interface crate and an example (Rust, soroban-sdk) |
| [circuits](circuits)   | What a proof about a real number shows (Noir)                                                              |
| [packages](packages)   | What other apps use: SDK, core, passkey, command line, assistant. And the prover                           |
| [services](services)   | The number service, the blind lookup, the address service, and the bundle the site runs                    |
| [examples](examples)   | Twelve small programs                                                                                      |
| [api](api)             | The one function behind the services on the hosted site                                                    |
| [scripts](scripts)     | Deploy, verify and prove on the test network, and the launch on the main network                           |
| [docs](docs)           | The integration guide, the architecture, and a guide without code                                          |
| [design](design)       | The design language and the pictures                                                                       |

The working rules for people and coding agents are in [AGENTS.md](AGENTS.md), and how to contribute in [CONTRIBUTING.md](CONTRIBUTING.md).

## What was built when

Dates are in UTC, and each row can be checked in the git history. [CHANGELOG.md](CHANGELOG.md) has every change.

| When               | What                                                                                                                                                                                                                    | In git                                                                                                                                |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Up to 13 December  | The first prototype: link, pay and turn off a number, the blind lookup, the address service for wallets, the first app                                                                                                  | [`v0.1.0`](https://github.com/mericcintosun/mergen/releases/tag/v0.1.0)                                                               |
| 14 December        | Link the wallet you already have, payments in dollars with a note, and the link checked inside every payment                                                                                                            | [`v0.1.0...c92f0c8`](https://github.com/mericcintosun/mergen/compare/v0.1.0...c92f0c8)                                                |
| 15 December        | The launch on Stellar's main network, written and rehearsed                                                                                                                                                             | [`c92f0c8...d37cb7f`](https://github.com/mericcintosun/mergen/compare/c92f0c8...d37cb7f)                                              |
| 17 to 19 December  | Version 0.2, the person behind the number: marks and moves, live prices, standing orders, limits for assistants, wallets that open with a fingerprint, the languages, a new app and site, the packages and the examples | [`d37cb7f...v0.2.0`](https://github.com/mericcintosun/mergen/compare/d37cb7f...v0.2.0)                                                |
| 19 December, 23:36 | Mergen on Stellar's main network: the contracts, a made-up number, a payment from an ordinary wallet, and the proof                                                                                                     | [`mainnet.json`](contracts/deployments/mainnet.json)                                                                                  |
| 20 December        | Version 0.2.1, a review of the whole project, and a required check in CI that the code on Stellar is this code                                                                                                          | [`v0.2.0...v0.2.1`](https://github.com/mericcintosun/mergen/compare/v0.2.0...v0.2.1)                                                  |
| 22 December        | Version 0.2.2, a fix for a payment right after another one. Since the evening of 20 December, a person can link their own number on the public site, with Telegram and our word                                         | [`v0.2.1...v0.2.2`](https://github.com/mericcintosun/mergen/compare/v0.2.1...v0.2.2)                                                  |
| 22 and 23 December | Version 0.2.3, the rest of that fix, and two examples with other companies on the test network, Fystack and Gaian                                                                                                       | [`v0.2.2...v0.2.3`](https://github.com/mericcintosun/mergen/compare/v0.2.2...v0.2.3)                                                  |
| 23 December        | The example with Gaian ran in Gaian's sandbox: dollars that came to a phone number paid the test PIX code of Gaian's docs. The shop's money and the identity check are simulated                                        | [the payment on Stellar](https://stellar.expert/explorer/testnet/tx/77cab984363b3534a7506dc375cd5e9b5053af15b2c125b3cdbb8c010585e7f5) |
| 23 December        | Version 0.3.0, a real number without our word: a circuit, a contract that checks Telegram's signature and the proof, and a prover for the person's own device                                                           | [`v0.2.3...v0.3.0`](https://github.com/mericcintosun/mergen/compare/v0.2.3...v0.3.0)                                                  |
| 24 to 26 December  | Version 0.3.1: the app shows a payment being stopped, a number can be kept for longer, monthly payments go out by themselves, a practice login, an example with two signatures, and no long wait for one slow server    | [`v0.3.0...v0.3.1`](https://github.com/mericcintosun/mergen/compare/v0.3.0...v0.3.1)                                                  |

## Licence

MIT, see [LICENSE](LICENSE). Third-party fonts, icons and flags keep their own licences. The flags are from country-flag-icons (MIT, see [apps/web/public/flags/LICENSE.txt](apps/web/public/flags/LICENSE.txt)).
