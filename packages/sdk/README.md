# @mergenpay/sdk

Pay a phone number on Stellar. The number is looked up without telling anybody which one it is, and the money moves only if the number still leads to the wallet the payer saw.

```sh
npm install @mergenpay/sdk @stellar/stellar-sdk
```

```ts
import { payPhoneNumber, picturesOf } from "@mergenpay/sdk";

const result = await payPhoneNumber({
  number: "+447700900100", // a made-up number that is always linked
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

A person logs in with Telegram, and Telegram signs an answer with their number in it. Their own device makes a zero-knowledge proof about that answer, and a contract on Stellar checks both. So nobody has to take a company's word for a real number, and no server gets the number for this.

```ts
// When the person presses the button. Nobody is asked, so the login window can open at once.
const started = startNumberProof({ owner: address }); // null: no such contract here
const idToken = await yourLoginWindow(started.clientId, started.nonce);

const linked = await claimProvenNumber({
  owner,
  salt: started.salt, // keep it on this device
  idToken,
  makeProof, // 5 to 15 seconds in a browser
  onNumber: showTheNumber, // before the proof is made
});
```

`makeProof` comes from [packages/telegram-proof](../telegram-proof), which is not on npm yet. `claimProvenNumber` looks at everything that can be wrong before it asks for a proof. The errors of its own are `not_proven`, when the answer is not Telegram's, is for another wallet, is older than 15 minutes or was refused by the contract, and `no_proof`, when this device could not make the proof. A link lasts 30 days, and the same call makes it longer: the person keeps their mark.

**Whose word counts** depends on the number. `vouchingFor(number, deployment)` has the rule, and `resolvePhone` follows it: the contract (`deployment.telegram`) for real numbers, and `deployment.attester` for the demo's made-up ones. Each found record says who it was in `record.attester`. Hand that on as `attester` to `moveNumber`, `revokeNumber`, `createOrder`, `allowAssistant` and `prepareCheckedPayment`; `payPhoneNumber` does it by itself. With an `attester` of your own, your word counts for every number.

**Only for trying out.** The contract and the circuit are not audited, and the tools that make the proofs have [known mistakes](../../SECURITY.md#known-and-not-solved-yet). [The integration guide](../../docs/INTEGRATE.md#real-phone-numbers) has the login window, what a contract has to name, and what all this does not promise. [examples/real-number](../../examples/real-number) does it with a pretend login.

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
| `rejected`, `unavailable`                                 | Any other refusal, or a network that could not be asked                                          |

`explain(reason)` gives the same as `{ means, hint }`, for logs.

## Another deployment, another network

Every function takes the places it works with. Give none and it uses `TESTNET_DEPLOYMENT`. Give `deployment` for another one as a whole, or single places (`attesterUrl`, `pepperUrl`, `directory`, `pay`, `lookupKey`). Then nothing is filled in for you, so a service of your own is never mixed with a contract of the demo's.

A target with `networkPassphrase: MAINNET.networkPassphrase` and an RPC server of the main network works there. Nothing in this package uses the main network unless it is told to.

## What leaves the device

With a blind lookup service (the demo has one) only a blinded point: nobody is told which number was looked up, and the answer is checked against the deployment's public key. Without one, the number goes to the number service in the body of a request. It is never in a URL, and nothing here logs.

Not audited.

## Test

```sh
pnpm --filter @mergenpay/sdk test
pnpm --filter @mergenpay/sdk typecheck
```

The unit tests stand in for the network. The calls run for real on the test network in [examples](../../examples), a link of a real number with a pretend login among them, and in the repository's `pnpm chain:proof`.
