# @mergenpay/sdk

Pay a phone number on Stellar. The number is looked up without telling anybody which one it is, and the money moves only if the number still leads to the wallet the payer saw.

```sh
npm install @mergenpay/sdk @stellar/stellar-sdk
```

If npm warns about axios: Stellar's own SDK asks for an older version of it. `"overrides": { "axios": "^1.22.0" }` in your `package.json` brings the corrected one.

```ts
import { payPhoneNumber, picturesOf } from "@mergenpay/sdk";

const result = await payPhoneNumber({
  number: "+447700900100", // a made-up number, linked until 18 March 2027
  amount: "5", // 5 test dollars
  note: "Invoice 014",
  from: address, // the payer
  signTransaction: kit.signTransaction, // any wallet with the standard function (SEP-43)
  confirm: ({ record }) => askThePayer(picturesOf(record.mark)),
});

if (result.status === "paid") console.log(result.explorerUrl);
else console.log(result.message); // "not_paid": no payment was made, and why
```

With no address given, everything goes to the **public demo on the test network** and its test money. It runs in browsers, in Node 22.12 or newer and in workers. ESM, with types; `require()` works in current Node as well. `@stellar/stellar-sdk` is a peer dependency, so your app and this package share one copy.

More ways to use Mergen, from a wallet to a contract, are in [the integration guide](../../docs/INTEGRATE.md).

## People, not addresses

Stellar draws a **mark** for a person when they first get a number. Apps show it as three pictures, the same three to the payer and to the owner. The mark stays when the owner moves the number to another wallet. It changes when anybody else gets the number.

```ts
import { checkPerson, picturesOf, resolvePhone } from "@mergenpay/sdk";

const found = await resolvePhone("+447700900100");
if (found.status === "found") {
  picturesOf(found.record.mark); // [{ emoji: "🦊", en: "fox", es: "zorro", tr: "tilki" }, …]
  checkPerson(found.record, known); // "first_time" | "same" | "moved" | "someone_else"
}
```

Remember `{ mark, owner }` of everybody you pay. `payPhoneNumber` takes it as `known` and warns, or refuses, when the number belongs to somebody else.

## What is in the package

### Pay

| Function                                  | What it does                                                                                                                                                          |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `payPhoneNumber({ … })`                   | The whole payment. Never throws: the answer is `paid`, `not_paid` with a reason, or `unknown`                                                                         |
| `resolvePhone(number, places?)`           | Finds the person behind a number. `found`, `none`, `expired`, `conflict`, `invalid`, `rate_limited` or `unavailable`                                                  |
| `prepareCheckedPayment({ … })`            | Builds the payment only, for an app that signs and sends in its own way. `worth` has Stellar check the exchange rate too                                              |
| `submitSigned(rpcUrl, transaction)`       | Sends a signed transaction and follows it until the network has decided                                                                                               |
| `freshAccount(read, passphrase, address)` | An account for its next transaction. Asks again while the server that answers has not seen the last one that this program sent with `submitSigned` or `submitPayment` |
| `walletSigner(address, signTransaction)`  | Turns a wallet's function into a signer for everything below. Takes only its signature, and only for the transaction that was built                                   |
| `signWithKey(keypair)`                    | A `signTransaction` for programs without a wallet: a server that pays people, a script, a test                                                                        |

A payment in dollars can be made in XLM: give `dollars: "5", asset: "XLM"`. The amount is worked out from a price feed on Stellar, and the pay contract reads the same feed again inside the payment. If the rate has moved by more than 1% (`maxOffPercent`), nothing is sent.

A link ends when its owner does not renew it, and `resolvePhone` answers `expired`. With `includeEnded: true` the answer also says who had the number (`was`), so that your app can offer them to link it again. That needs a blind lookup service, which the demo has. Nobody may be paid by that record.

### Link, move, unlink

| Function                                | What it does                                                                                  |
| --------------------------------------- | --------------------------------------------------------------------------------------------- |
| `claimDemoNumber({ owner, number? })`   | Links a made-up number to a wallet                                                            |
| `startNumberProof`, `claimProvenNumber` | Link [a real number](#real-phone-numbers), after a login with Telegram. Test network only     |
| `vouchForNumber`, `linkNumber`          | Links the numbers of your own users, which you have checked yourself, with a key of your own  |
| `moveNumber({ identifier, from, to })`  | Moves the number to another wallet, with both wallets' approval. Payers see the same pictures |
| `revokeNumber({ owner, identifier })`   | Unlinks it. Only the owner signs, and no service can refuse                                   |

An owner is a `Keypair`, or `{ address, signTransaction, signAuthEntry? }` for a wallet.

A **contract account** (`C…`), such as [a smart wallet](../passkey/README.md#a-smart-wallet-for-the-other-passkeys), can own a number and pay one as well. It only approves, so it comes with somebody who sends the transaction and pays the fee: `{ address, signAuthEntry, feePayer }`. To pay from one, name the fee payer as the `source` of `prepareCheckedPayment`, then use `approveForContract` and `submitSigned`. `approveForContract` has the contract account approve the call that is sent and nothing else: a draft that asks it for another call, or for more than one approval, is `rejected` before anybody is asked.

### Real phone numbers

**This needs version 0.3.0 or newer.** Older versions have functions with the same names, which do not work any more. They do not find a number that was linked this way, and they still go by our word for real numbers.

A person logs in with Telegram, and Telegram signs an answer with their number in it. Their own device makes a zero-knowledge proof about that answer, and a contract on Stellar checks both. So nobody has to take a company's word for a real number, and no server gets the number for this.

```ts
// When the person presses the button. Nobody is asked, so the login window can open at once.
const started = startNumberProof({ owner: address }); // null: no such contract here
const idToken = await yourLoginWindow(started.clientId, started.nonce);

const linked = await claimProvenNumber({
  owner,
  salt: started.salt, // keep it on this device
  idToken,
  makeProof, // takes seconds: what was measured is below
  onNumber: showTheNumber, // before the proof is made
});
```

`makeProof` comes from [packages/telegram-proof](../telegram-proof), which is not on npm yet. A proof took 5 to 6 seconds in Chromium, 6 to 7 in WebKit and 2 to 2.5 in Node with four threads, measured on one new laptop with an M4 chip. No phone has been measured. `claimProvenNumber` looks at everything that can be wrong before it asks for a proof. The errors of its own are `not_proven`, when the answer is not Telegram's, is for another wallet, is older than 15 minutes or was refused by the contract, `not_a_phone`, when the number works in Telegram only (+888…), and `no_proof`, when this device could not make the proof. A link lasts 30 days, and the same call makes it longer: the person keeps their mark.

**Whose word counts** depends on the number, and this package works it out on the device: no answer of a server says it. `vouchingFor(number, deployment)` has the rule: the contract (`deployment.telegram`) for real numbers, and `deployment.attester` for the demo's made-up ones. A deployment can also name a contract for [practice numbers](#the-practice-login), and it counts for those alone. `resolvePhone` reads by it, `payPhoneNumber` pays by it, and `record.attester` of a found record is what the rule said. `moveNumber`, `revokeNumber`, `createOrder` and `allowAssistant` take it as `attester`, and answer `unavailable` to one that your deployment does not name. `prepareCheckedPayment` and `readDirectory` go by the attester that you give them, so give them the rule's; `readDirectory` is `unavailable` when the answer names another one. With an `attester` of your own, your word counts for every number.

A `+number*domain` address (`toFederationAddress`) trusts the server of that domain: a wallet that pays one takes that server's word for the wallet behind the number, and no contract looks the number up again, for a real number either.

**Only for trying out, on the test network.** Nobody outside has checked the contract, the circuit or the checker as it is used here, and the curve under the proofs [has been called insecure](../../SECURITY.md#known-and-not-solved-yet). [The integration guide](../../docs/INTEGRATE.md#real-phone-numbers) has the login window, what a contract has to name, and what all this does not promise. [examples/real-number](../../examples/real-number) does it with a pretend login.

### The practice login

**This needs version 0.3.1 or newer.**

An app can let people try all this without a number of their own, as the app on [the public site](https://mergen-pi.vercel.app/app) does. The demo has a second contract for that. It has the same code, but it believes a pretend login, whose key everybody knows. So its word counts for the made-up numbers +1 212 555 0100 to 0199 (`PRACTICE_RANGE`) and for nothing else. No function goes by it before your deployment names it:

```ts
const deployment = { ...TESTNET_DEPLOYMENT, practice: TESTNET_PRACTICE };

const started = startNumberProof({ deployment, owner: address, practice: true });
const idToken = await yourPracticeLogin(started.clientId, started.nonce);
const { salt } = started;
await claimProvenNumber({ deployment, owner, salt, idToken, makeProof, practice: true });
```

`yourPracticeLogin` answers like Telegram and signs with [the pretend key](../telegram-proof/src/pretend-telegram.ts), which is in this repository and not on npm. [Our page](../../apps/web/src/practice-login.ts) shows how. With the same `deployment`, a practice number is then found, paid, moved and unlinked like a real one. Three things are different:

- **A link lasts one day,** and not 30: there are a hundred of these numbers, for everybody.
- **`createOrder` and `allowAssistant` answer `unavailable`** to the practice contract as `attester`. An order pays for months, by an identifier that does not say what kind of number it is.
- **Your app has to say what it is.** `record.attester` is then `deployment.practice.contractId`. The login proves nothing about anybody.

Without `practice`, every function does what it did in 0.3.0, and by the rule these numbers are like any other. One way leads around the rule: `resolvePhone` with an `attesterUrl` and no `deployment` takes the word of that service, and ours knows the practice numbers. `isPracticeNumber(number)` says whether a number is one of them. Never put `TESTNET_PRACTICE` in the place of `telegram`: everybody could link everybody's number in your app then. As long as each contract has its own place, [the public key does no harm](../../docs/ARCHITECTURE.md#the-practice-login).

### Later, and again

| Function                                                                            | What it does                                                                                                       |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `createOrder`, `readOrders`, `stopOrder`, `runOrder`, `askToRunOrder`               | Standing orders: the same amount to the same person, every week or month. They follow the person to another wallet |
| `allowAssistant`, `readBudget`, `leftInBudget`, `spendAsAssistant`, `stopAssistant` | A budget for a program: these people, at most this much in any period, until a date                                |

The money stays in the payer's wallet until a payment is made. A payment that is due can be triggered by anybody, and it can only go to that person.

### Around a payment

| Function                                                         | What it does                                                                               |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `watchPayments`, `recentIncomingPayments`, `readPaymentMemo`     | Payments that arrive, with their notes                                                     |
| `readBalances`, `checkPayerFunds`                                | What a wallet holds, and whether it can pay                                                |
| `readContractBalances`, `readContractPayments`, `sendToContract` | The same for a contract account, which Horizon does not know, and a way to put money in it |
| `fetchRates`, `readPrice`, `amountForDollars`                    | What currencies are worth in dollars, from Reflector                                       |
| `fundAccount`, `createGuestKeys`, `prepareTestDollars`           | Test money, on the test network only                                                       |

## When something goes wrong

`payPhoneNumber` and `resolvePhone` never throw. The functions that link, move or unlink a number (`claimDemoNumber`, `claimProvenNumber`, `linkNumber`, `moveNumber`, `revokeNumber`) do not throw either: they answer `{ ok: true, … }` or `{ ok: false, error }`. Every other function that sends a transaction throws a `MergenError`. `reason` is safe to branch on, `hint` says what to do about it, `code` is the contract's own number and `hash` the transaction, once there is one.

| Reason                                                    | What happened                                                                                    |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `not_found`, `expired`, `conflict`                        | The number cannot be paid                                                                        |
| `recipient_changed`                                       | It leads to another wallet than the payer confirmed. Look it up again                            |
| `person_changed`                                          | Somebody else has the number now                                                                 |
| `new_owner`                                               | It came to this wallet less than 7 days ago. Ask the payer, then pay with `acceptNewOwner: true` |
| `rate_moved`, `no_rate`                                   | The exchange rate is not what the payer was told, or there is no fresh one                       |
| `not_enough`, `no_line`, `no_account`, `low_reserve`      | One of the two wallets cannot do it: too little money, or it cannot receive this asset           |
| `not_due`, `over_limit`, `not_a_listed_person`, `stopped` | A standing order or a budget does not allow it                                                   |
| `bad_schedule`, `too_many_rules`, `shared_account`        | The times do not fit, the payer has ten orders and budgets, or it is a shared account            |
| `taken`, `same_wallet`, `not_authorized`, `bad_voucher`   | A link, a move or an unlink was refused                                                          |
| `declined`                                                | The wallet did not sign, or an approval was refused. `refusedBy` then has the address, if known  |
| `failed`                                                  | A ledger took the transaction and the call in it failed. Only the fee was paid                   |
| `not_included`                                            | No ledger took it, and none can any more                                                         |
| `timeout`                                                 | It was sent and nobody could say how it ended. Look `hash` up before you send anything again     |
| `fee_too_high`                                            | The server asked for far more than the call costs. Nothing was signed                            |
| `rejected`, `unavailable`                                 | Any other refusal, or a network that could not be asked, or places that cannot do this safely    |

`explain(reason)` gives the same as `{ means, hint }`, for logs.

## Another deployment, another network

Every function takes the places it works with. Give none and it uses `TESTNET_DEPLOYMENT`. Give `deployment` for another one as a whole, or single places (`attesterUrl`, `pepperUrl`, `directory`, `pay`, `lookupKey`). Then nothing is filled in for you, so a service of your own is never mixed with a contract of the demo's. A `lookupKey` that is left out stands for the published test key, which hides nothing. Linking a real number does not go on with that: with single places that name a contract for real numbers (`directory.telegram`), `startNumberProof` gives `null` and `claimProvenNumber` answers `unavailable` until you name the key.

A target with `networkPassphrase: MAINNET.networkPassphrase` and an RPC server of the main network works there. Nothing in this package uses the main network unless it is told to.

## What leaves the device

With a blind lookup service (the demo has one) only a blinded point: nobody is told which number was looked up, and the answer is checked against the deployment's public key. Without one, the number goes to the number service in the body of a request, and what that service answers is taken on trust. It is never in a URL, and nothing here logs. A real number that a contract vouches for is not looked up in that way: `resolvePhone` answers `unavailable`, so `payPhoneNumber` pays nothing, and the number is not sent.

Not audited.

## Test

```sh
pnpm --filter @mergenpay/sdk test
pnpm --filter @mergenpay/sdk typecheck
```

The unit tests stand in for the network. The calls run for real on the test network in [examples](../../examples), a link of a real number with a pretend login among them, and in the repository's `pnpm chain:proof` and `pnpm chain:practice`.
