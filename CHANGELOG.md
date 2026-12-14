# Changelog

Every change that a user or a developer can notice, newest first. Dates are in UTC. The commits behind each entry are in the git history.

## Unreleased: since v0.1.0

### 2026-12-14

**Payments and unlinking**

- The app looks a number up again right before it sends a payment, and again after a wallet has approved one. If the number was unlinked, ended or moved to another wallet in the meantime, nothing is sent and the app says why. Before this, a confirm step left open could still pay an address that the number no longer led to. A browser test with two separate people guards it.
- The Pay tab looks the number up again every time it is opened.
- The app no longer says that "no one can pay" an unlinked number. It says what is true: the number no longer leads to your wallet.
- Bitget and Klever are no longer offered as wallets. Bitget's extension has no test network, and Klever's has no Stellar.

**SDK**

- A voucher is accepted only when the call the attester signed equals the expected `register` call byte for byte, signed by the attester's own address.
- A link that reached Stellar is never reported as failed. When the network cannot be asked how a transaction ended, the result is `timeout` with the number, the identifier and the transaction hash.
- Records that ask not to be found, and records of one customer inside a shared account, read as "none", because a plain payment cannot serve them.
- `watchPayments` reports payments again where event streams are blocked.
- `createGuestKeys` gives the faucet 45 seconds and checks the account before it reports a failure.

**Services and hosting**

- The number service limits callers per owner and overall, and groups IPv6 addresses, so one caller can no longer take every demo number.
- Every page is served with a content security policy.

## v0.1.0: 2026-12-13

The first public version: the directory and pay contracts on Stellar testnet, the three services, the SDK and the command line tool, and the web app that links a demo number, gets paid by number, pays a number and unlinks.
