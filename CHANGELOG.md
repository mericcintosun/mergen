# Changelog

Every change that a user or a developer can notice, newest first. Dates are in UTC. The commits behind each entry are in the git history.

## Unreleased: since v0.1.0

### 2026-12-14

**New**

- **Link the wallet you already have.** "Use my own wallet" links a demo number to a Stellar wallet in the browser. The wallet approves the link and the unlink itself, and the money lands in it.
- **Pay in dollars.** A payment is in dollars (USDC, a test dollar here) unless it is changed to XLM. Linking a number lets its wallet receive dollars, in the same approval.
- **Stellar checks the link inside every payment.** All payments in the app go through the pay contract. One that was approved before an unlink moves nothing after it.
- **Longer notes.** A note can be 64 bytes long and travels inside the payment.
- **A faster start.** The demo wallets are made as soon as the app is open, so the first link takes about 7 to 11 seconds after the press instead of 16.

**Payments and unlinking**

- The Pay tab looks the number up again every time it is opened.
- "Start over" asks first while a number is still linked, and offers to unlink it.
- Paying a number you unlinked says "Nothing was sent" as its headline.
- The app no longer says that "no one can pay" an unlinked number. It says what is true: the number no longer leads to your wallet.
- Bitget and Klever are no longer offered as wallets. Bitget's extension has no test network, and Klever's has no Stellar.

**Contracts** (a new deployment on testnet; the first one is no longer used)

- The pay contract moves XLM and USDC, takes a note, and has `link`, which registers a number and opens the owner's line for dollars in one approval.
- When the attester, and not the owner, deletes a live record, the number stays reserved for its owner for up to 7 days.
- A new customer inside a shared account counts as a new recipient.
- Tests with real signatures cover `register`, `link`, `revoke` and `pay`.

**SDK**

- A voucher is accepted only when the call the attester signed equals the expected `register` call byte for byte, signed by the attester's own address.
- A link that reached Stellar is never reported as failed. When the network cannot be asked how a transaction ended, the result is `timeout` with the number, the identifier and the transaction hash.
- Records that ask not to be found, and records of one customer inside a shared account, read as "none", because a plain payment cannot serve them.
- `watchPayments` reports payments again where event streams are blocked.
- `createGuestKeys` gives the faucet 45 seconds and checks the account before it reports a failure.
- `prepareCheckedPayment` takes an asset, an amount and a note, and says why the contract refused. `linkInDirectory` links through the pay contract. `claimDemoNumber` takes the pay contract as `pay`.
- `watchPayments` and `recentIncomingPayments` report issued assets, payments made through a contract with their note, and money that was changed on the way.
- `createGuestKeys` can buy the payer some test dollars, and `fundAccount` gives an address test money.
- A fee above 1 XLM is refused before anything is signed.

**Docs**

- [docs/INTEGRATE.md](docs/INTEGRATE.md): four ways to let another app, a wallet or a contract pay a phone number.

**Services and hosting**

- The number service limits callers per owner and overall, and groups IPv6 addresses, so one caller can no longer take every demo number.
- Every page is served with a content security policy.

## v0.1.0: 2026-12-13

The first public version: the directory and pay contracts on Stellar testnet, the three services, the SDK and the command line tool, and the web app that links a demo number, gets paid by number, pays a number and unlinks.
