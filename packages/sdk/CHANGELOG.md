# Changelog

## 0.3.1

Nothing that worked with 0.3.0 has to be changed.

- **A payment right after `fundAccount` or `prepareTestDollars` waits for the new account.** Several servers stand behind one address of Stellar's test network. One that is a ledger behind says that there is no such account, and the first payment failed with that. Now the SDK asks again for up to six seconds, for an account that it has had made.
- **One slow server behind Stellar's address does not hold a call up.** A question that is still open after three seconds is asked again beside the first one, once more after three more, and the first answer counts. Before, one late answer made a look-up `unavailable` after ten seconds, and held a payment up for fifteen. `submitSigned` sends a transaction again too when it has heard nothing for three seconds, and the first server may still answer. A question ends after 15 seconds in all. With a `fetch` of your own, that one can now be called up to three times for one question. Horizon is asked in the same way. Its questions had no end at all: with one silent server, `createGuestKeys` or `checkPayerFunds` could wait for five minutes.
- **`submitSigned` with a transaction that an earlier call has sent gives no wrong `not_included`.** Stellar refuses it the second time, because it is too late or a ledger has it. When the question which of the two it was got no answer, that counted as "no ledger has it". Now it goes on asking, and says `timeout` when nobody can tell.
- **`no_account` means that a server has looked.** Before, a payment could end with it when the server was only too busy to answer, for a wallet that has an account. That is `unavailable` now.
- **`claimProvenNumber` takes `days`:** for how long the link lasts. Without it, a link lasts 30 days, which is also the most. Until a link ends, only its wallet can move it or turn it off, so a wallet that will be gone soon should not get a whole month.
- **A practice login,** for an app that lets people try how a real number is linked without a number of their own. `startNumberProof` and `claimProvenNumber` take `practice: true`, and the deployment has to name the practice contract (`TESTNET_PRACTICE`). It counts for +1 212 555 0100 to 0199 and for no other number, and such a link lasts a day. Without it, nothing is different. [How to use it](https://github.com/mericcintosun/mergen/blob/main/packages/sdk/README.md#the-practice-login)
- New is the error `not_a_phone`: a number that Telegram gives out itself (+888…), and that works nowhere else. 0.3.0 linked such a number, and nobody could pay it.
- With `includeEnded`, `resolvePhone` and `readDirectory` also say who had a number whose link has ended (`was`), so that an app can offer to link it again. Nobody may be paid by it.

## 0.3.0

**A contract vouches for real phone numbers now, in place of our number service.** The person logs in with Telegram, their device makes a zero-knowledge proof about the answer that Telegram has signed, and a contract on Stellar checks both. No server gets the number for this. It is on the test network, not audited, and only for trying out: see [Real phone numbers](https://github.com/mericcintosun/mergen/blob/main/packages/sdk/README.md#real-phone-numbers).

What you have to change:

- `startNumberProof` asks nobody any more. It answers at once, without a promise, with `{ clientId, nonce, salt }`, or with `null` where there is no such contract. `expiresAt` is gone: what counts is that Telegram's answer is at most 15 minutes old when the number is linked.
- `claimProvenNumber` takes that `salt` and no `nonce`, and `makeProof`, a function that makes the proof. New is the error `no_proof`: this device could not make it.
- Version 0.2.3 does not find a real number that was linked in the new way. Its record stands under another identifier and another attester. This version, in turn, does not go by our word for a real number any more: whoever linked one between 20 and 23 December 2026 has to link it again. That is also true of a link by one of the two first contracts for real numbers, from 23 December: they checked the proofs of older tools, and the deployment names the new contract only. Made-up numbers stay as they are, and so does everything with an `attester` of your own.
- `Deployment` has a new field, `telegram`: the contract, or `null` where there is none. You only notice it if you write a deployment out yourself.
- If you do more with a number that you have found, hand `record.attester` on. `moveNumber`, `revokeNumber`, `createOrder` and `allowAssistant` take it as `attester`. Without it they go by the deployment's, which is right for made-up numbers only. An `attester` that the deployment does not name, as its own or as the contract in `telegram`, is `unavailable`, and nothing is signed.
- Without a blind lookup service, `resolvePhone` does not find a real number that a contract vouches for. It answers `unavailable` and does not send the number, and `payPhoneNumber` pays nothing. The number service would have to say which record is the number's, and the device could not check that. Made-up numbers are found as before, and so is every number where the `attester` is your own.
- With single places in place of a `deployment`, a real number is linked only when `lookupKey` is among them. Without it `startNumberProof`, which takes `lookupKey` now, gives `null`, and `claimProvenNumber` answers `unavailable`. Everywhere else the published test key stands in for a key that is left out, and that key hides no number. A `deployment` as a whole has its key.

What else is new:

- `vouchingFor(number, deployment)` says whose word counts for a number, and under which of its identifiers it is stored.
- `resolvePhone` says in `record.attester` who vouches for the record. That is what `vouchingFor` gives for the number, and never what a server answered. `payPhoneNumber` names the same one in the payment. A record of a stand-in store, from `claimDemoNumber` with an `attesterUrl` and no `directory`, names none.
- `readDirectory` answers `unavailable` when Stellar's server names another attester than the one that it was asked for. Before, it handed that one on in `attester`. Anybody can be an attester, so a server could name one of its own.
- `attester: TESTNET_DEPLOYMENT.telegram.contractId` in a deployment accepts nothing but what Telegram has signed.
- `MergenError.refusedBy` says whose approval was refused, when Stellar told. Such an error is `declined`, or `no_account` when the account that has to approve does not exist. Before, the number that another contract gave as its reason could be read as one of ours.
- A link that is made longer is read back with its new end. Before, a server that was behind could answer with the old one.
- With a blind lookup service and no directory contract, `resolvePhone` asks the number service for both identifiers that a real number can have.
- A read asks as nobody. So `readContractBalances` does not need its `attester` any more, and ignores it.

## 0.2.3

- The second of two payments in a row goes through even when the server that simulates it has not seen the first one. Before, a payment out of a budget could end in `failed` with the fee gone, and a wallet that had just got its dollars could end in `no_line`. The SDK now remembers the newest ledger with a transaction of its own, and simulates again while a server is behind it. It waits up to one ledger's time for that, and for the account's number.
- `submitSigned` knows the last valid second of a transaction whose fee somebody else pays. Before, it could say `not_included` after 90 seconds, while a ledger could still take it.
- `explain("no_line")` says that one of the two wallets cannot hold the asset. It can be the payer's own.
- The comment on `PaymentError` says what it means when no answer came: the payment may have gone through.
- The README and the comment on `PayResult` say what `not_paid` means. With the reason `failed` the network fee is gone. Before, they said that nothing was sent.

## 0.2.2

- A payment right after another transaction of the same account no longer fails because of its sequence number. Stellar's servers can be a ledger apart, and the one that answered next could still give out a number that was used up. The SDK now remembers the last number that a ledger took from each account, and asks again while a server is behind. When a server that is behind refuses a transaction, `submitSigned` hands the same signed one over again.
- `submitSigned`, called again with a signed transaction that a ledger has already taken, says what became of it. Before, it could say `not_included`, as if nothing had been sent.
- With `require()`, a `Keypair` of your program is taken for a key. Node then loads another build of Stellar's SDK for your program than for this package, and `claimDemoNumber`, `moveNumber` and `revokeNumber` answered with a wrong reason.
- New: `freshAccount(read, networkPassphrase, address)` gives your app the account for a transaction that it builds itself, and asks again in the same way. It knows the transactions that this program sent with `submitSigned` or `submitPayment`.

## 0.2.1

No change in the code.

- The README says which functions throw and which answer `{ ok: false, error }`, and that `explain(reason)` gives `{ means, hint }`.
- With `@mergenpay/core` 0.2.1, the Spanish name of 🥐 is "croissant".

## 0.2.0

The first version on npm.

- `payPhoneNumber`: the whole payment in one call, with any wallet that has the standard `signTransaction`.
- `TESTNET_DEPLOYMENT`, the public demo, wherever no address is given.
- People: marks, pictures and `checkPerson`, which tells a person who changed wallets from somebody else with their number.
- `moveNumber`, `claimProvenNumber`, and `vouchForNumber` with `linkNumber` for the numbers of your own users.
- Payments in dollars with the exchange rate checked by Stellar, standing orders, and budgets for assistants.
- One error type, `MergenError`, with a reason for code, a hint for developers and the contract's number.
- `@stellar/stellar-sdk` is a peer dependency. `CheckedPayment` is now `CheckedPaymentOptions`.
- `approveForContract` has a contract account approve only the call that is sent. A server that asks it to approve another call, or two, gets `rejected`, and nothing is signed.
- A question to Stellar's server ends after 15 seconds.

What came before is in the [changelog of the project](https://github.com/mericcintosun/mergen/blob/main/CHANGELOG.md).
