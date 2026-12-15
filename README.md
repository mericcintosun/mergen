# Mergen

[![CI](https://github.com/mericcintosun/mergen/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/mericcintosun/mergen/actions/workflows/ci.yml)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-1e5a47)](LICENSE)
[![Network: Stellar testnet](https://img.shields.io/badge/network-Stellar%20testnet-17181a)](#on-stellar-testnet)

**Pay a phone number from the Stellar wallet you already have.**

![Mergen: a phone number card joined by a thin arc to a Stellar wallet](apps/web/public/og.png)

Mergen links a phone number to a Stellar wallet. Someone who knows your number can pay you without asking for a long address: their app looks the number up, finds your wallet and pays it. You can turn the link off at any time, and from then on the number no longer leads to you.

|                                          Link a number                                          |                                                   Get paid                                                   |                                              Turn it off                                               |
| :---------------------------------------------------------------------------------------------: | :----------------------------------------------------------------------------------------------------------: | :----------------------------------------------------------------------------------------------------: |
| ![A thread uncoils from a number card and reaches a wallet](design/images/gif/mergen-link.webp) | ![A coin travels along the thread from the number card to the wallet](design/images/gif/mergen-arrives.webp) | ![The thread lets go of the wallet and coils back onto the card](design/images/gif/mergen-unlink.webp) |

This repository is a working prototype on **Stellar testnet**. The link between a number and a wallet is a record in a Soroban contract, written and removed by the owner's own transactions. The demo uses test money, throwaway keys and made-up demo numbers, and it never touches the main network. [What is real, simulated and planned](#what-is-real-simulated-and-planned) lists every part and its status.

- **Source:** https://github.com/mericcintosun/mergen
- **Live site:** https://mergen-pi.vercel.app (the site, the app and the three services on one origin; test money only)
- **Contracts on testnet:** [directory](https://stellar.expert/explorer/testnet/contract/CCGRXVOIROKMTYUKYB36DX4LJCLNAZWRT7PAONT3PS2DLUBM5QVK6UAT) and [pay](https://stellar.expert/explorer/testnet/contract/CC4ZT63HEH2WRK4R4W5OEB3DVGDKUQZTTABGFNSUXAOMLJKABHODLBZE)
- **Check it yourself:** three commands, in [Verify it](#verify-it)
- **What changed, and when:** [CHANGELOG.md](CHANGELOG.md)

## See it

<table>
  <tr>
    <td width="312" valign="top">
      <img src="docs/media/mergen-demo.webp" width="300" alt="The app on a phone: a demo number is linked, $1 is sent to it with a note, the money arrives, the owner slides to unlink, and a second payment answers that nothing was sent">
    </td>
    <td valign="top">

**The whole loop, recorded from the running app on Stellar testnet.**

1. **Get a demo number.** The app makes a wallet in the tab and links a made-up number to it with the owner's own transaction.
2. **Pay the number.** Type it, add a note, review, hold to send. The money arrives under "Received" with its note.
3. **Slide to unlink.** One transaction by the owner. The app then asks two readers and says "Checked just now".
4. **Pay it again.** "Nothing was sent. You unlinked this number, so it leads to no wallet now."
5. **Activity.** Every row opens its transaction on a public explorer.

Steps 1 to 3 are real testnet transactions, and step 4 sends nothing. Only the waits on the network are cut from the recording.

</td>
  </tr>
</table>

|                                Linked                                 |                                Review                                |                            Sent                             |                              Unlinked                              |                                  Nothing was sent                                   |                          Activity                           |
| :-------------------------------------------------------------------: | :------------------------------------------------------------------: | :---------------------------------------------------------: | :----------------------------------------------------------------: | :---------------------------------------------------------------------------------: | :---------------------------------------------------------: |
| ![My number: a linked demo number](docs/screenshots/app-1-linked.png) | ![Review: send $1 to the number](docs/screenshots/app-2-confirm.png) | ![Sent: $1, with its note](docs/screenshots/app-3-sent.png) | ![Unlinked, checked just now](docs/screenshots/app-4-unlinked.png) | ![Nothing was sent: the number was unlinked](docs/screenshots/app-5-not-linked.png) | ![Activity: four rows](docs/screenshots/app-6-activity.png) |

The site and the app come in two looks:

|                                Light look                                 |                                Dark look                                |
| :-----------------------------------------------------------------------: | :---------------------------------------------------------------------: |
| ![The landing page in the light look](docs/screenshots/landing-light.png) | ![The landing page in the dark look](docs/screenshots/landing-dark.png) |

## Contents

- [See it](#see-it)
- [What it is and who it is for](#what-it-is-and-who-it-is-for), with the [earlier work it builds on](#earlier-work-this-builds-on)
- [Run it](#run-it)
- [Verify it](#verify-it)
- [On Stellar testnet](#on-stellar-testnet)
- [What a person can do in the app](#what-a-person-can-do-in-the-app)
- [How it works](#how-it-works)
- [What is real, simulated and planned](#what-is-real-simulated-and-planned)
- [For developers](#for-developers)
- [Privacy and security notes](#privacy-and-security-notes)
- [Repository layout](#repository-layout)
- [Tests and CI](#tests-and-ci)
- [Brand and assets](#brand-and-assets)
- [Licence](#licence)

## What it is and who it is for

Stellar payment apps keep rebuilding the same field: "send to a phone number". Each app keeps its own private list of numbers, so a number registered with one app is usually unknown to the next. Mergen builds that field once, as a shared public record.

- **For a person who gets paid:** one thing to share, and it is the number people already have.
- **For a wallet or a payment app:** one call turns a number into a Stellar address, and one more pays it with the link checked inside the payment. Wallets that already accept the standard `+<number>*<domain>` address (SEP-0002) need no code at all. [docs/INTEGRATE.md](docs/INTEGRATE.md) has every way, ready to copy.

The design in four sentences:

1. A record in the **directory contract** links an identifier to a wallet address. The identifier is derived from the number; the number itself is never written to Stellar.
2. An app derives the identifier through a **blind evaluation**, so the service that helps does not see the number, and then reads the record from the contract.
3. The owner **unlinks** with one transaction of their own. No service takes part, so no service can refuse or delay it.
4. Every payment in the app goes through the **pay contract**, which checks the record again inside the same transaction. A payment signed before an unlink fails after it.

Mergen never holds money. A payment goes from the payer's account to the recipient's account.

### Earlier work this builds on

Paying a phone number is not a new idea. These came first:

| Earlier work                                                                                                                                                                                | What it already did                                                                                                            | What Mergen does differently                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| [SEP-0002](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0002.md), Stellar's standard for `name*domain` addresses                                                   | Named phone numbers as user names, for example `+14155550100*stellar.org`                                                      | Serves that standard from a public record instead of one company's table              |
| The LOBSTR wallet's `+<number>*lobstr.co` addresses, and [Vesseo's payments to a phone number](https://stellar.org/blog/developers/making-international-remittances-easy-with-pay-by-phone) | Payments to a phone number on Stellar, inside one wallet: the person paid has, or opens, an account there                      | Any app can read the record, and its owner removes it without asking any app          |
| [ODIS](https://docs.celo.org/build/tools/libraries-sdks/contractkit/odis) and [Social Connect](https://github.com/celo-org/Social-Connect) on Celo                                          | A hidden number, a blind lookup and a public registry whose issuers the reader chooses. Our blind lookup follows the same idea | Runs on Stellar as a contract, and a payment can check the record again inside itself |

## Run it

Requirements:

- Node 24 (see `.nvmrc`) and pnpm 10 (the version is pinned in `package.json`; `corepack enable` provides it).
- Internet access: the app talks to Stellar testnet (Friendbot, Horizon and Soroban RPC).
- Only for the contract tests and `pnpm chain:verify`: Rust 1.96.0 with the `wasm32v1-none` target (pinned in `contracts/rust-toolchain.toml`).
- Only for `pnpm chain:verify` and for deploying contracts of your own: the Stellar CLI.

```sh
pnpm install
pnpm dev
```

Then open http://localhost:5173.

The first `pnpm dev` does three things:

1. It builds the two shared packages (`@mergen/core` and `@mergen/sdk`).
2. It runs [scripts/chain-setup.mjs](scripts/chain-setup.mjs). The script makes a throwaway attester key for this machine and a sample payee key, asks Friendbot for test money for both, and registers the sample number +44 7700 900 100 in the public directory contract under this machine's attester. It writes the settings to `services/attester/.dev.vars` and `apps/web/.env.local`. Git ignores both files, and no key is printed.
3. It starts the web app and the three local services.

The first run prints this (your attester and transaction differ):

```text
First run: preparing this machine to keep links on Stellar testnet…
Ready. This machine's records on Stellar testnet:
  Directory     https://stellar.expert/explorer/testnet/contract/CCGRXVOIROKMTYUKYB36DX4LJCLNAZWRT7PAONT3PS2DLUBM5QVK6UAT
  Attester      https://stellar.expert/explorer/testnet/account/G…
  Sample payee  https://stellar.expert/explorer/testnet/tx/…
```

Later runs only check that the sample record is still there, and register a new one when it has ended after 90 days.

If Stellar testnet cannot be reached on the **first** run, the script prints `Links stay in the local stand-in store: …` and the app still runs. In that mode links are kept by a local store instead of the contract, and "About this demo" in the app says so. A machine that is already set up has no such fallback: while testnet cannot be reached, linking and lookups answer "unavailable".

| Process                                              | Port |
| ---------------------------------------------------- | ---- |
| Web app (Vite)                                       | 5173 |
| `services/bridge`: wallet address service (SEP-0002) | 8791 |
| `services/attester`: number service                  | 8792 |
| `services/pepper`: blind lookup service              | 8793 |

The web app proxies `/svc/attester`, `/svc/pepper` and `/svc/wallets` to the services, so the browser calls same-origin paths. Port 8787 is not used. All settings and their defaults are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#configuration).

## Verify it

Three commands, in this order. Each one says what it shows and what it prints.

### 1. See it work

```sh
pnpm dev
```

Open http://localhost:5173/app. The guide in the corner of the app ("Try it · 1 of 4") names each step.

| Step | What you do                                             | What you see                                                                     |
| ---- | ------------------------------------------------------- | -------------------------------------------------------------------------------- |
| 1    | "Get a demo number"                                     | A made-up number, linked to a demo wallet made in the tab                        |
| 2    | "Pay it from our test wallet", "Review", "Hold to send" | "Sent", and the money under "Received" on the My number tab                      |
| 3    | "Slide to unlink"                                       | "Unlinked. This number no longer leads to your wallet." and "Checked just now"   |
| 4    | "Try paying it again", "Review"                         | "Nothing was sent" and "You unlinked this number, so it leads to no wallet now." |

Steps 1 to 3 send transactions on Stellar testnet, and step 4 sends nothing. The Activity tab lists what happened, and each row opens its transaction on a public explorer ("View on Stellar").

To see where the link is kept, ask the number service:

```sh
curl -s http://localhost:8792/health
```

```text
{"ok":true,"service":"attester","network":"testnet","keyVersion":0,"store":"stellar","contractId":"CCGRXVOIROKMTYUKYB36DX4LJCLNAZWRT7PAONT3PS2DLUBM5QVK6UAT","attester":"G…"}
```

`"store":"stellar"` means the directory contract, and `"keyVersion":0` the published test key. The attester is this machine's own.

### 2. Unlinking stops a payment that was signed earlier

With `pnpm dev` still running, in a second terminal:

```sh
pnpm chain:proof
```

[scripts/chain-proof.mjs](scripts/chain-proof.mjs) links a demo number the way the app does, pays it through the pay contract in test dollars with a note, signs a second payment and keeps it, unlinks, and then sends the payment it kept. It uses new throwaway keys and test money, and holds no secret of the project. It prints (numbers, balances and links differ on every run):

```text
Making a new owner and a new payer, with test money…
Linking a demo number to the owner's wallet, in one approval…
  +44 7700 900 … is linked.

Before the unlink, who finds the number?
  found    the contract on Stellar
  found    the SDK lookup (number stays on this machine)
  found    the wallet address service

While the number is linked, the payer sends 1 USDC to it…
  Paid. Owner's balance: … -> … USDC
  The note that came with it: Lunch, thanks

The payer signs a second payment of 1 USDC and keeps it unsent…
The owner unlinks. Nobody else signs…

After the unlink, who finds the number?
  none     the contract on Stellar
  none     the SDK lookup (number stays on this machine)
  none     the wallet address service

Sending the payment that was signed before the unlink…

Result
  The payment signed before the unlink: failed on Stellar
  Owner's balance before: … USDC, after: … USDC

Check it yourself
  Link                  https://stellar.expert/explorer/testnet/tx/…
  Payment while linked  https://stellar.expert/explorer/testnet/tx/…
  Unlink                https://stellar.expert/explorer/testnet/tx/…
  Payment after unlink  https://stellar.expert/explorer/testnet/tx/…
```

The exit code is 0 only when the last payment is on the ledger as failed and the owner's balance did not change. The payments are in XLM instead when nobody on testnet's market is selling test dollars at that moment. [A recorded run](#a-recorded-run-of-the-proof) lists the four transactions of one earlier run.

### 3. The deployed code is this source

```sh
pnpm chain:verify
```

[scripts/chain-verify.mjs](scripts/chain-verify.mjs) builds both contracts from this checkout and compares their SHA-256 with the code that Stellar testnet holds. It only reads: no key, no account, no fee. The build needs Rust and the Stellar CLI; without them the script compares with the last local build and says so.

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

The exit code is 0 when both match, 1 when one differs or the check could not finish, and 2 when there is no local build to compare with. This result was reproduced on 2026-12-14 on two platforms: macOS on Apple silicon (two folders, each built from scratch) and Linux on GitHub Actions (`ubuntu-latest`). Both builds gave the same two SHA-256 values, the ones the code on testnet has.

### More checks

Run these with `pnpm dev` running.

| Claim                                                                                  | How to check                                                                                                                    | What you should see                                                                                                     |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| A wallet can turn a number into an address through the standard lookup                 | `curl -i 'http://localhost:8791/address?q=%2B447700900100*sandbox.localhost&type=name'`                                         | `200` and `{"stellar_address":"+447700900100*sandbox.localhost","account_id":"G…","memo_type":"text","memo":"TESTNET"}` |
| The same lookup from a terminal, with the number kept on this machine                  | `pnpm --filter @mergen/cli build && node packages/cli/dist/cli.mjs resolve +447700900100 --pepper http://localhost:8793 --json` | `"status": "found"`, `"path": "blind"` and `"store": "stellar"`                                                         |
| The unit tests pass                                                                    | `pnpm test`                                                                                                                     | Every workspace passes; the counts are in [Tests and CI](#tests-and-ci)                                                 |
| The contract tests pass                                                                | `cd contracts && cargo test`                                                                                                    | `49 passed` for the directory and `34 passed` for the pay contract                                                      |
| The whole loop works in a browser on testnet, and no number or key leaks from the page | `pnpm --filter @mergen/web exec playwright install chromium` once, then `pnpm --filter @mergen/web e2e`                         | 72 tests pass: the trail, an own wallet, the presses and every page, in 3 projects (desktop, phone, reduced motion)     |
| Types, lint and formatting are clean                                                   | `pnpm typecheck && pnpm lint && pnpm exec prettier --check .`                                                                   | No errors                                                                                                               |

### Against the live site

The proof and the browser trail also run against the public deployment instead of the local services. Neither needs `pnpm dev`; the proof needs the packages built once.

```sh
pnpm build
MERGEN_ORIGIN=https://mergen-pi.vercel.app pnpm chain:proof
E2E_BASE_URL=https://mergen-pi.vercel.app pnpm --filter @mergen/web e2e
```

On 2026-12-14 the proof exited 0 against that address and all 63 browser tests passed.

## On Stellar testnet

The addresses are in [contracts/testnet.json](contracts/testnet.json). `pnpm chain:deploy` wrote that file when it deployed the contracts on 2026-12-14.

| What                                      | Address                                                                                                                                                                 |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Directory contract                        | [`CCGRXVOIROKMTYUKYB36DX4LJCLNAZWRT7PAONT3PS2DLUBM5QVK6UAT`](https://stellar.expert/explorer/testnet/contract/CCGRXVOIROKMTYUKYB36DX4LJCLNAZWRT7PAONT3PS2DLUBM5QVK6UAT) |
| Pay contract                              | [`CC4ZT63HEH2WRK4R4W5OEB3DVGDKUQZTTABGFNSUXAOMLJKABHODLBZE`](https://stellar.expert/explorer/testnet/contract/CC4ZT63HEH2WRK4R4W5OEB3DVGDKUQZTTABGFNSUXAOMLJKABHODLBZE) |
| XLM as a contract (the network's own)     | [`CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`](https://stellar.expert/explorer/testnet/contract/CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC) |
| Circle's test dollar, USDC, as a contract | [`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`](https://stellar.expert/explorer/testnet/contract/CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA) |
| Attester of the deployment in that file   | [`GDNNW4FTXVVXTPFDT5JJTPXPCGMP6U6QGOSRQAO3XYCQTZASL6YW4Z25`](https://stellar.expert/explorer/testnet/account/GDNNW4FTXVVXTPFDT5JJTPXPCGMP6U6QGOSRQAO3XYCQTZASL6YW4Z25)  |
| Sample payee, linked to +44 7700 900 100  | [`GDBH427CX2A5LLE7WKBJZ6SEB2CY7OEF6NZPTHJW4TNX3X5CK2I5X4BD`](https://stellar.expert/explorer/testnet/account/GDBH427CX2A5LLE7WKBJZ6SEB2CY7OEF6NZPTHJW4TNX3X5CK2I5X4BD)  |

- The directory was deployed **without an admin**. Its `upgrade` function fails with `NoAdmin`, so the code at that address cannot be replaced by anyone.
- The directory is one public contract. Records are stored per attester, and anyone may be an attester. A clone of this repository does not deploy anything: its first `pnpm dev` registers its own attester and sample record in the same contract.
- The sample record was registered in transaction [`dfdd9394…edb6`](https://stellar.expert/explorer/testnet/tx/dfdd93940eec94d5b2e016e275a6a8e5140e980f17db13f67a7f56c06fcfedb6).
- The first version of both contracts, deployed on 2026-12-11, stays on testnet. The app, the services and the scripts no longer use it.
- Testnet stores a contract only for a limited time. `pnpm chain:keepalive` extends it for both contracts; anyone can run it, and it needs no key of this project.

### A recorded run of the proof

One run of `pnpm chain:proof`, on 2026-12-14. Four transactions in four consecutive ledgers:

| Step                                                                       | Result on Stellar | Ledger  | Transaction                                                                                                                    |
| -------------------------------------------------------------------------- | ----------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Link: one approval by the owner links the number and opens the dollar line | Successful        | 6249698 | [`8a1551b0…1a57`](https://stellar.expert/explorer/testnet/tx/8a1551b0ae932dca6277ecd267a4c1a448d353196376e6f7b365e280a26e1a57) |
| Payment of 1 USDC with a note through the pay contract, while linked       | Successful        | 6249699 | [`d9921b24…01bf`](https://stellar.expert/explorer/testnet/tx/d9921b2495f81b9907a1ba1802212b05ead727668960186340567fc794e901bf) |
| Unlink: the owner revokes, and nobody else signs                           | Successful        | 6249700 | [`8a394b84…0efe`](https://stellar.expert/explorer/testnet/tx/8a394b8453cd51bda1b4235bfea9520a3f3fe7d2fb1dade847b0991e8bb30efe) |
| The payment that was signed before the unlink, sent after it               | **Failed**        | 6249701 | [`3e2513c8…3f1f`](https://stellar.expert/explorer/testnet/tx/3e2513c8801e3b70a8d727fe55d06eef355b330e54d236fcf83b14c5c0a23f1f) |

The fourth transaction is on the ledger as failed: Stellar ran the check inside the payment, found no record, and moved no money.

## What a person can do in the app

The app is three tabs, and each tab is a route. No route, title or stored value ever carries a phone number.

| Route           | Tab       | What it does                                                                                                                                         |
| --------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/app`          | My number | Get a demo number, see money arrive with its note, see when the link ends, slide to unlink                                                           |
| `/app/pay`      | Pay       | Pick a country, type a number, see whether it is linked, set an amount and a note, choose which wallet pays, review, hold to send                    |
| `/app/activity` | Activity  | One list of what happened in this visit: money sent and received, numbers linked and unlinked. Each row opens its transaction with "View on Stellar" |

- **Link a number to a demo wallet.** "Get a demo number" links a made-up number to a wallet made in the browser tab, with that wallet's own transaction on Stellar testnet. The link ends by itself after 24 hours.
- **Link it to the wallet you already have.** "Use my own wallet" looks for wallet extensions in the browser (Varial, formerly Freighter, and Rabet, Hana and OneKey). The wallet approves the link and the unlink itself, and the money lands in it. A wallet that is new to the test network gets free test money first.
- **Get paid.** Payments to the number show up under "Received" as they arrive, each with the note the payer wrote. Dollars and XLM are added up apart.
- **Pay a number.** The country picker has 245 flags and a search. The field formats the number as you type and says what is wrong in plain words ("Keep typing.", "Too many digits for …", "This is not a phone number in …", "No country uses this code."). The amount is 1 to 100.
- **In dollars, or in XLM.** A payment is in dollars (USDC, a test dollar here) unless you change it with one press.
- **Add a note.** Up to 64 bytes. It travels inside the payment, so it is public, and the field says so.
- **Pay from our test wallet or from your own.** The app builds the payment for the test network, the wallet only approves it, and the app accepts the answer only if it is the same payment signed by the same account.
- **An unlink stops payments on their way.** Stellar checks the link again inside each payment. One that was approved before the unlink moves nothing after it, and the app says so.
- **Unlink.** Slide to unlink. The app then asks two readers whether they still find the number, and says "Checked just now".
- **Pay it again.** The answer is "Nothing was sent. You unlinked this number, so it leads to no wallet now."
- **Two looks.** Paper and ink, or graphite. The switch is in every header.

The site around the app is three plain pages: `/` (landing), `/how-it-works` and `/privacy`. The interface never shows an address, a transaction ID or a technical word; that depth lives in this file and in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## How it works

```mermaid
flowchart TB
  wallet["Another Stellar wallet"]
  app["Web app"]

  subgraph services["Three small services"]
    addresses["Wallet address service"]
    numbers["Number service"]
    blind["Blind lookup service"]
  end

  subgraph stellar["Stellar testnet"]
    horizon["Horizon"]
    directory["Directory contract"]
    pay["Pay contract"]
  end

  wallet -- "standard address lookup" --> addresses
  addresses -- "asks for a record" --> numbers
  app -- "asks for a voucher" --> numbers
  app -- "sends a blinded point" --> blind
  numbers -- "reads records" --> directory
  app -- "revoke, resolve" --> directory
  app -- "pay, and link with a dollar line" --> pay
  app -- "watches for money that arrives" --> horizon
  pay -- "resolve, inside a payment" --> directory
```

### The record and its attesters

The directory stores one record per pair of **identifier** and **attester**. A record says: according to this attester, the number behind this identifier belongs to this Stellar address. It holds the owner, the time it was verified, the time this owner first held it, and an expiry of at most 180 days.

An attester is the party that vouches that a number belongs to an owner. In this prototype the number service is the attester, and it only vouches for made-up demo numbers that it hands out itself. A reader names the attesters it trusts when it calls `resolve`. If two of them disagree about a number, the answer is `Conflict` and nothing can be paid.

The contract never sees a phone number, holds no money, and has no way to list records or to find a number from an address. Its functions and error codes are in [contracts/README.md](contracts/README.md).

### Linking: a voucher, then the owner's own transaction

```mermaid
sequenceDiagram
  participant O as Owner's wallet
  participant N as Number service
  participant D as Directory contract

  O->>N: POST /v1/demo/voucher with the owner's address
  N->>D: Is this demo number free (a simulated read)
  N-->>O: A demo number and a voucher for one register call
  Note over O: Checks the voucher:<br/>this contract, this owner<br/>and this number
  O->>D: register, signed by the owner, carrying the voucher
  Note over D: Requires both signatures<br/>and a fresh issue time
  D-->>O: Record stored
  O->>D: Reads the record back
```

The voucher is a Soroban authorization entry signed by the attester for one exact `register` call. It names the contract, the identifier, the owner and the two times, and it stops working after about five minutes. The number service never sends a transaction: the owner's wallet does, and pays the fee.

The app sends `register` through the pay contract's `link` function. It registers the number and, in the same approval by the owner, opens the owner's line for dollars, so whoever links a number can be paid in dollars from the start. The voucher is the same one, because the attester signs for the `register` call alone. If any part fails, nothing is kept.

### Looking a number up without sending it

```mermaid
sequenceDiagram
  participant P as Payer's app
  participant B as Blind lookup service
  participant D as Directory contract

  Note over P: H is the number,<br/>hashed to a curve point.<br/>B is H times a random r.
  P->>B: B, which looks random
  B-->>P: Z, which is B times the service key
  Note over P: Checks Z against<br/>the public key, removes r,<br/>derives the identifier
  P->>D: resolve(identifier, attesters) as a simulated call
  D-->>P: The owner's address, or NotFound, Expired or Conflict
```

The blind evaluation is on BLS12-381 (`packages/core`). The service learns nothing about the number from the point it receives, and the app rejects an answer that does not match the service's public key. The app then reads the contract through Soroban RPC, so no service of this project is asked who owns a number.

One honest limit: the key in this prototype is a **published test key**. Anyone can compute the identifier of any number with it, so the identifier hides nothing here. See [Privacy and security notes](#privacy-and-security-notes).

### Unlinking, and the check inside a payment

```mermaid
sequenceDiagram
  participant P as Payer
  participant C as Pay contract
  participant D as Directory contract
  participant O as Owner

  P->>P: Signs a payment to the number and keeps it
  O->>D: revoke, signed by the owner alone
  P->>C: Sends the payment signed earlier
  C->>D: resolve(identifier, attesters)
  D-->>C: NotFound
  C-->>P: The transaction fails and no money moves
```

`revoke` needs one signature: the owner's (the attester may also revoke a record it vouched for). The entry is deleted, so `resolve` answers `NotFound` as soon as that transaction is in a ledger. When the attester deletes a live record, the number stays reserved for its owner for up to 7 days, so a stolen attester key cannot hand it to somebody else at once.

The pay contract's `pay` function resolves the record, requires that the recipient the payer confirmed is still the record's owner, asks for an explicit yes when the owner changed less than 7 days ago, and only then moves the money, XLM or USDC, straight from the payer to the recipient. This is what [the recorded run](#a-recorded-run-of-the-proof) shows.

Every payment in the web app takes this path. So an approval that waits for minutes in somebody's wallet is safe too: if the number was unlinked in the meantime, Stellar refuses the payment and the app says that nothing was sent. A wallet that knows nothing about Mergen is different. It sends a plain payment to the address it looked up, so it can still pay an address it looked up before the unlink.

### The standard address for other wallets

```mermaid
sequenceDiagram
  participant W as A Stellar wallet
  participant A as Wallet address service
  participant N as Number service
  participant D as Directory contract

  W->>A: GET /.well-known/stellar.toml
  A-->>W: Where the address lookup is
  W->>A: GET /address with q set to number*domain and type set to name
  A->>N: POST /v1/lookup with the number in the body
  N->>D: resolve, as a simulated call
  D-->>N: The record
  N-->>A: The owner's address
  A-->>W: account_id
```

> [!WARNING]
> Use this with a wallet that is set to the Stellar **test network**. The standard has no way to say which network an address belongs to, so a wallet on the main network would get the same answer. The demo numbers lead to throwaway test accounts: real money sent to one would be lost.

`services/bridge` is a SEP-0002 federation server. A wallet that accepts `+447700900100*<domain>` in its recipient field can pay a Mergen number without any Mergen code. Every miss gets the same 404, and there are no redirects. The standard puts the number in the query string of the GET. The app's own check after an unlink asks the same question with `POST /address` and a JSON body, so the app never puts a number in a URL.

## What is real, simulated and planned

"Real" means it runs against Stellar testnet with test money. The app says the same in plain words under "About this demo" in its menu.

| Part                                         | Status                 | Today                                                                                                                                                                                                                                              |
| -------------------------------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The link between a number and a wallet       | Real, on testnet       | A record in the directory contract. The owner's wallet sends `register` with the attester's voucher and pays the fee.                                                                                                                              |
| Unlinking                                    | Real, on testnet       | The owner's own `revoke` transaction. No service takes part.                                                                                                                                                                                       |
| Lookup in the app                            | Real, on testnet       | Blind evaluation, then the browser reads the contract through Soroban RPC.                                                                                                                                                                         |
| Payments in the app                          | Real, on testnet       | Every payment goes through the pay contract, in USDC (Circle's test dollar) or XLM, with an optional note. Stellar checks the link again inside the payment.                                                                                       |
| Incoming payments and Activity               | Real, on testnet       | A Horizon payment stream with a 4-second poll beside it: dollars and XLM, sent plainly or through a contract. Activity is an in-memory list of real results and clears when the page closes.                                                       |
| Demo wallets and test money                  | Real, on testnet       | Two keys made in the browser and kept in memory only. Friendbot funds the payer. In one transaction the payer creates the owner account with 5 XLM and buys test dollars on testnet's own market. When nobody is selling any, the app pays in XLM. |
| Your own wallet, to link or to pay from      | Real, with a limit     | Works through Stellar Wallets Kit, for four browser wallet extensions. It was checked with a stand-in for the extension, not with an installed extension.                                                                                          |
| Wallet address service (SEP-0002)            | Real, with a limit     | Answers curl and the Stellar SDK. A wallet can only reach it on a public HTTPS domain, not on localhost.                                                                                                                                           |
| Demo numbers                                 | Real                   | Made-up numbers from +44 7700 900 000 to 999, a range the UK regulator reserves for fiction. No real person can hold one.                                                                                                                          |
| The blind lookup key                         | **Simulated**          | A published test key. The blind step runs for real, but anyone can compute any identifier, so it gives no privacy here.                                                                                                                            |
| Rate limits                                  | **Simulated**          | Counters in the memory of each instance. They reset on a restart or a cold start and are not shared between instances.                                                                                                                             |
| The local record store                       | **Simulated**          | A local store that stands in for the contract. It is used only when the directory is not configured, for example when testnet could not be reached on a machine's first run.                                                                       |
| Proving that a real number is yours          | Planned                | Not built. Only demo numbers handed out by the number service can be linked. The interface says "Coming later".                                                                                                                                    |
| A secret lookup key, held by several parties | Planned                | Not built.                                                                                                                                                                                                                                         |
| The main network                             | Prepared, not launched | [scripts/mainnet](scripts/mainnet/README.md) puts the two contracts and one made-up number there, step by step and by hand. The demo itself stays on testnet.                                                                                      |

## For developers

**Want your own app to pay a phone number?** [docs/INTEGRATE.md](docs/INTEGRATE.md) shows four ways, from a wallet that needs no code to one HTTP request and one contract call. The sample number is always linked, so you can try it right away.

Each workspace has its own short README: [apps/web](apps/web/README.md), [packages/core](packages/core/README.md), [packages/sdk](packages/sdk/README.md), [packages/cli](packages/cli/README.md), [services/attester](services/attester/README.md), [services/pepper](services/pepper/README.md), [services/bridge](services/bridge/README.md), [services/hosted](services/hosted/README.md) and [contracts](contracts/README.md).

### SDK quick start

`@mergen/sdk` is a workspace package (it is not published to npm). This example links a demo number, looks it up, pays it and unlinks it on testnet. It expects `pnpm dev` to be running.

```ts
import { readFile } from "node:fs/promises";
import { Horizon } from "@stellar/stellar-sdk";
import {
  TESTNET,
  claimDemoNumber,
  createGuestKeys,
  prepareCheckedPayment,
  recentIncomingPayments,
  resolvePhone,
  revokeDemoNumber,
  submitSigned,
} from "@mergen/sdk";

const attesterUrl = "http://localhost:8792";
const pepperUrl = "http://localhost:8793";

// Where the records are: the directory contract, and the attester this number service signs as.
const health = await (await fetch(`${attesterUrl}/health`)).json();
const directory = {
  rpcUrl: TESTNET.rpcUrl,
  contractId: health.contractId,
  attester: health.attester,
};

// The pay contract, and the two assets it moves: XLM and USDC, a test dollar here.
const deployment = JSON.parse(await readFile("contracts/testnet.json", "utf8"));
const pay = { payContractId: deployment.pay, assets: deployment.assets };
const [xlm, usdc] = ["XLM", "USDC"].map((code) => pay.assets.find((a) => a.code === code));

// Two throwaway testnet accounts: Friendbot funds the payer, the payer creates the owner and
// buys some test dollars. `dollars` is false when nobody on testnet is selling any.
const { owner, payer, dollars } = await createGuestKeys({
  horizonUrl: TESTNET.horizonUrl,
  friendbotUrl: TESTNET.friendbotUrl,
  dollars: usdc,
});

// Link a demo number. The service signs a voucher; the owner sends the transaction. The same
// approval lets the owner receive dollars.
const link = await claimDemoNumber({ attesterUrl, owner, directory, pay });
if (!link.ok) throw new Error(link.error);

// Look it up. Only a blinded point leaves this process, and the record comes from the contract.
const found = await resolvePhone(link.number, { attesterUrl, pepperUrl, directory });
if (found.status !== "found") throw new Error(found.status);

// Pay it. Stellar reads the record again inside the payment, and moves the money only if the
// number still leads to the recipient the payer confirmed.
const payment = await prepareCheckedPayment({
  rpcUrl: TESTNET.rpcUrl,
  payContractId: pay.payContractId,
  attester: directory.attester,
  identifier: found.record.identifier,
  from: payer.publicKey(),
  to: found.destination,
  assetId: (dollars ? usdc : xlm).contractId,
  amount: "1",
  note: "Lunch, thanks",
  acceptNewOwner: true, // the number was linked a moment ago
});
payment.sign(payer);
const { hash } = await submitSigned(TESTNET.rpcUrl, payment);

// What the owner received, with the note.
const horizon = new Horizon.Server(TESTNET.horizonUrl);
const [received] = await recentIncomingPayments({ horizon, account: owner.publicKey(), ...pay });

// Unlink. The owner's own transaction; no service takes part.
const unlink = await revokeDemoNumber({
  attesterUrl,
  owner,
  identifier: link.record.identifier,
  directory,
});
```

After the unlink, `resolvePhone` returns `{ status: "none", path: "blind" }` for the same number. `resolvePhone` never throws for a network or service error; it returns one of `found`, `none`, `expired`, `conflict`, `invalid`, `rate_limited` or `unavailable`.

`owner` can also be a wallet that signs elsewhere: `{ address, signTransaction }`. [scripts/chain-proof.mjs](scripts/chain-proof.mjs) is a complete program that uses the same calls. The full list of exports is in [packages/sdk/README.md](packages/sdk/README.md).

### Command line

```sh
pnpm --filter @mergen/cli build
node packages/cli/dist/cli.mjs resolve +447700900100 --pepper http://localhost:8793
```

```text
Found: G…
Lookup path: blind (the number was not sent)
Identifier: c50d6d5b11641d167c57a3626292628f5e37207e435ed033a44b56bc394aac2e (published test key)
Claimed: 2026-…  Expires: 2027-…
Record store: the directory contract on Stellar testnet
```

Options: `--attester <url>` (default `http://localhost:8792`), `--pepper <url>` (take the blind path) and `--json`. Exit codes: 0 found; 1 none, expired or conflict; 2 invalid input; 3 rate limited or unavailable. The command never prints the number.

### HTTP endpoints

Every service sends `Access-Control-Allow-Origin: *` and `Cache-Control: no-store` on every response, answers `OPTIONS` with 204, and writes no URL, body, number or identifier to a log.

| Service                       | Endpoint                                                       | What it does                                                                             |
| ----------------------------- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Number service (8792)         | `GET /health`                                                  | Says where records are kept, and for which contract and attester                         |
|                               | `POST /v1/demo/voucher` `{ owner }`                            | Picks a free demo number and signs a voucher for one `register` call (201)               |
|                               | `POST /v1/lookup` `{ number }`                                 | Lookup by number: this service sees the number, reads the contract, and stores nothing   |
|                               | `GET /v1/records/:identifier`                                  | Lookup by the 64-character identifier                                                    |
|                               | `POST /v1/dev/fund` `{ address }`                              | Friendbot proxy, used only if the browser cannot reach Friendbot                         |
|                               | `POST /v1/demo/claim`, `POST /v1/demo/revoke`                  | The local stand-in store only; both answer 404 when records are on Stellar               |
| Blind lookup service (8793)   | `GET /health`, `GET /v1/key`                                   | Health check; the public test key and its version                                        |
|                               | `POST /v1/evaluate` `{ keyVersion, blinded }`                  | Blind evaluation of one point                                                            |
| Wallet address service (8791) | `GET /.well-known/stellar.toml`                                | `FEDERATION_SERVER` and the testnet passphrase                                           |
|                               | `GET /address?q=<number>*<domain>&type=name`                   | The SEP-0002 lookup that wallets use                                                     |
|                               | `POST /address` `{ "q": "<number>*<domain>", "type": "name" }` | The same lookup with the question in the body, for callers that keep numbers out of URLs |
|                               | `GET /health`                                                  | Health check                                                                             |

Request and response types, error codes and serving rules are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#http-interfaces).

### Configuration

No setting is needed to run the project: `pnpm dev` writes the two local files it needs. The one secret is the attester key (`ATTESTER_SECRET`), a throwaway testnet key that signs vouchers and nothing else. The full table is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#configuration).

To deploy contracts of your own to testnet instead of using the public ones, run `pnpm chain:deploy`. It needs Rust and the Stellar CLI, uses throwaway keys, and rewrites `contracts/testnet.json`.

### Hosting

The site and the three services can be served from one origin: `vercel.json`, `api/svc.js` and [services/hosted](services/hosted/README.md) describe that deployment. How it is built, how requests are routed and how it differs from local development are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#hosting).

## Privacy and security notes

What the code does:

- **The phone number stays in memory.** It is never put in a URL of the site or the app, a page title, browser storage or a cookie. The end-to-end test checks each of these.
- **Lookups do not send the number.** The app sends a blinded point, then reads the contract by identifier. The number itself goes to a service in two cases only: the number service names the demo number it hands out, and the check after an unlink sends the number in two POST bodies.
- **The services write nothing to a log.** No service writes a URL, a body, a number or an identifier to a log, and request logging is switched off in each service's `wrangler.jsonc`. That holds for the services as this repository runs them; a hosting platform's own log is a separate matter, listed below.
- **Keys made in the browser stay in memory.** They are never stored or logged, and they are gone when the tab closes.
- **A wallet only signs.** When a person links or pays with their own wallet, the app builds the transaction and accepts only a signature by the connected account over that exact transaction.
- **The attester key signs vouchers only.** It never sends a transaction and never holds funds that matter: it is a throwaway testnet key, kept in a file that git ignores.

The limits, stated plainly:

- **The lookup key is published.** With it anyone can compute the identifier of any number, and records are public, so anyone can find out which demo numbers are linked. The blind step shows the mechanism; it does not protect anything in this prototype.
- **Anyone who knows a number can find the wallet linked to it.** That is what the product is for, and it stays true in any later version.
- **A voucher is free.** The number service gives a voucher for a free demo number to any address that asks. Nothing proves that a number is yours, which is why only made-up numbers exist here.
- **A host keeps its own request log.** On a hosted deployment the host logs requests to the function that runs the services. A wallet's `GET /address` carries the number in the query string, because that is how SEP-0002 defines the lookup, so the host's log can hold it. The app's own check uses a POST with the number in the body.
- **Rate limits are kept in each instance's memory.** They reset when an instance restarts, including a cold start on a host, and they are not shared between instances.
- **The directory cannot be upgraded.** It has no admin. A fix means a new deployment and a new address.
- **Contract storage has a lifetime.** A record is stored for up to 180 days. The contracts themselves stay on testnet only while someone extends them: `pnpm chain:keepalive` does that for both, and anyone can run it. The date they are stored until is in [contracts/README.md](contracts/README.md#storage-lifetime).
- **A link is forgotten with its tab.** If the tab closes before an unlink, this app cannot unlink that number any more, and the link ends by itself after 24 hours. A demo wallet's key is gone with the tab. Your own wallet still has its key, and the directory accepts its `revoke` at any time, but the app has no screen for that yet.
- **A note is public.** It is part of the payment.
- **Another wallet can still pay an address it looked up before an unlink.** Stellar checks the link inside a payment only when the payment goes through the pay contract. Every payment in this app does; a plain payment from another wallet does not.
- **A stolen attester key is slowed down, not stopped.** It cannot give a linked number to somebody else for up to 7 days, but it can take numbers offline, and it can link numbers that nobody has linked.
- **Linking and paying with your own wallet was checked with a stand-in for the wallet extension, not with an installed extension.**
- **The contracts are not audited.**

To report a problem, see [SECURITY.md](SECURITY.md).

## Repository layout

```text
apps/web            the site and the app: Vite, React, React Router, Tailwind CSS, shadcn/ui, Motion
packages/core       phone numbers and the demo range, blind BLS, identifier derivation, wire formats
packages/sdk        lookup, link and unlink, the directory client, payments, testnet helpers
packages/cli        mergen resolve: the lookup from a terminal
services/attester   the number service: demo numbers, vouchers, lookups
services/pepper     the blind lookup service
services/bridge     the wallet address service: stellar.toml and the SEP-0002 lookup
services/hosted     the three services behind one handler, for a hosted deployment
contracts/          the directory and pay contracts (Soroban, Rust) and testnet.json
scripts/            chain-setup, chain-proof, chain-verify, chain-keepalive, chain-deploy and copy-flags
scripts/mainnet     puts the contracts and one made-up number on the main network, by hand
api/, vercel.json   the function and the settings of the hosted deployment
docs/               ARCHITECTURE.md, INTEGRATE.md, the screenshots and the recorded demo
design/             BRAND.md, the image prompts and the images
.github/workflows   ci.yml
```

More detail on every part is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). The rules for contributors and coding agents are in [AGENTS.md](AGENTS.md), and [CONTRIBUTING.md](CONTRIBUTING.md) is the short way in.

## Tests and CI

| Suite              | Command                               | Tests | What it covers                                                                                                                                                                                                           |
| ------------------ | ------------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@mergen/core`     | `pnpm --filter @mergen/core test`     | 33    | Phone formats, blind BLS, identifier derivation, wire formats                                                                                                                                                            |
| `@mergen/sdk`      | `pnpm --filter @mergen/sdk test`      | 88    | Lookup paths, link and unlink, the directory client, payments and links through the pay contract, notes, incoming payments, wallet signatures                                                                            |
| `@mergen/cli`      | `pnpm --filter @mergen/cli test`      | 4     | Output, exit codes, and that the number is never printed                                                                                                                                                                 |
| `@mergen/attester` | `pnpm --filter @mergen/attester test` | 44    | Vouchers, lookups, limits, both record stores                                                                                                                                                                            |
| `@mergen/pepper`   | `pnpm --filter @mergen/pepper test`   | 11    | Blind evaluation and bad points                                                                                                                                                                                          |
| `@mergen/bridge`   | `pnpm --filter @mergen/bridge test`   | 24    | The SEP-0002 serving rules, GET and POST                                                                                                                                                                                 |
| `@mergen/hosted`   | `pnpm --filter @mergen/hosted test`   | 34    | The three services behind one handler, and the routing of rewritten paths                                                                                                                                                |
| `@mergen/web`      | `pnpm --filter @mergen/web test`      | 351   | The state machine, effects, dollars, an own wallet, the phone field, notes, presses during a page change, page heads, and the word list for interface copy                                                               |
| Contracts          | `cd contracts && cargo test`          | 83    | 49 for the directory, 34 for the pay contract, some of them with real signatures                                                                                                                                         |
| End to end         | `pnpm --filter @mergen/web e2e`       | 72    | The whole trail on real testnet, linking an own wallet (a stand-in for the extension), an unlink that stops a payment in another browser, presses that must never be lost, and every page opening, in 3 browser projects |

That is 589 unit tests in 8 workspaces and 83 contract tests. The counts are from runs on 2026-12-15. `pnpm test` runs every unit suite; it calls nothing on Stellar. The end-to-end suite makes throwaway keys, takes test money from Friendbot and sends real testnet transactions, so it is started by hand.

CI is [.github/workflows/ci.yml](.github/workflows/ci.yml), on every push to `main` and every pull request. It has two jobs:

- **Format, lint, typecheck, test, build:** `prettier --check`, `eslint`, `tsc`, the unit tests, the production build and the hosted handler's build. It then opens every page of that production build in a browser.
- **Contracts:** `cargo fmt --check`, `cargo clippy -D warnings`, `cargo test` and `stellar contract build`. It prints the SHA-256 of both built contracts and then runs `pnpm chain:verify`; that last step reads from the public testnet, so it is informational and never fails the job.

## Brand and assets

- [design/BRAND.md](design/BRAND.md): colour, type, grid, motion, the rule that the interface uses no technical words, and the list of things this design never does.
- [design/ASSET-PROMPTS.md](design/ASSET-PROMPTS.md): the prompts and export steps for the generated images.
- [design/images](design/images): the generated stills and the three loops at the top of this file. The image at the very top is `apps/web/public/og.png`, rendered from code.
- [docs/screenshots](docs/screenshots) and [docs/media/mergen-demo.webp](docs/media/mergen-demo.webp): taken from the running app on Stellar testnet, the app and the recording on 2026-12-14. The recording is one real run; only the waits on the network are cut from it.

## Licence

[MIT](LICENSE).
