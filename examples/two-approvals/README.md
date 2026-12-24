# A payment that waits for a second signature

A company's account needs two signatures for every payment: Ana signs on Monday, and Ben on Wednesday. On Tuesday the supplier they want to pay changes wallets. An ordinary payment on Stellar still goes through on Wednesday, and the money is in a wallet that nobody opens any more. A payment to the supplier's phone number with Mergen stops instead, because Stellar looks the number up once more at the moment when the money would move. The company still has its money, sees that the number leads to a new wallet, and pays that one.

This program plays the story on Stellar's **test network**, with both kinds of payment in one run. It needs no account and no key of yours. It makes new ones, with free test money and a made-up number.

```sh
npm install
npm start
```

From a checkout of this repository: `node examples/run.mjs two-approvals`. The program checks what it says, the balances too, and ends with exit code 1 at the first thing that is not so.

## What it prints

```text
The days are a story and pass at once. The transactions are real, with test money.

Before it starts
  The company's account pays only when Ana and Ben have both signed.
    https://stellar.expert/explorer/testnet/tx/c2e06404b6c56175797a1b4792ac2ea6da9225cd52d760c632b000d1c1081b38
  The supplier has the number +44 7700 900 992.
  Three pictures stand for the person behind it: donut, glasses, giraffe.
    https://stellar.expert/explorer/testnet/tx/6fe33a3d61eb8c701978b75d2acbf5379c86317b672b27bb184a16b533ba7fe9

Monday
  Ana prepares 40 XLM for the number, good for three days, and signs.
  One signature is not enough: Stellar does not take the payment yet.
  Ben gets it as text, as if by mail: AAAAAgAAAABLcYHJiFzC… (2060 characters).
  To compare, both sign an ordinary payment of 1 XLM to the address behind the number.

Tuesday
  The supplier changes wallets and takes the number along.
    https://stellar.expert/explorer/testnet/tx/d96dba78138af5f23c21f82b5280695de691bba066be5bad8806d6464866d0a4

Wednesday
  Ben's program reads the text, looks the number up, and says not to sign:
    "It pays another wallet than the one the number leads to now."
  He is in a hurry and signs all the same.
  Stellar looks the number up as well, inside the payment, and refuses it:
    "The number leads to another wallet than the payer confirmed."
  Nothing was paid.
    https://stellar.expert/explorer/testnet/tx/84f1b12a4a38ce602d53f7e007f92789e2c32947a1b3a0670e87d6406f34689f
  The ordinary payment looks nothing up. It is in the old wallet, which nobody opens any more.
    https://stellar.expert/explorer/testnet/tx/725c1b09561e0532ac8697da5d061b64556db9fccbb35e34915d36bcae6ccae9
  Ana looks the number up. The pictures are the same: the same person, with another wallet.
  She prepares the payment again and signs. Ben's program has no objection, and he signs too.
    https://stellar.expert/explorer/testnet/tx/e4ce6a20e83c96c823ac9cbd4c65cc8599bd0eba789358e62fa6a9943b5d5bbe

The balances agree: the old wallet got 1 XLM, and the new one 40 XLM.
```

That was a run on 24 December 2026. It took 38 seconds, and the links lead to its transactions. The refused one is in the public history as well, [as failed](https://stellar.expert/explorer/testnet/tx/84f1b12a4a38ce602d53f7e007f92789e2c32947a1b3a0670e87d6406f34689f). It cost a fee of 0.0009 XLM, which Ana's account paid, and the company nothing.

## A person looks, and the network looks

Ben's program ([check.mjs](check.mjs)) looks the number up by itself and compares the text with the invoice, part by part. That is worth doing. It also finds another amount or another number, and it costs nothing. But Ben can be in a hurry, or sign with a tool that shows no such warning.

What happens at the end does not depend on him, on Ana, or on a server of ours. The payment names the number and the wallet that it led to on Monday. Mergen's [pay contract](../../contracts/pay/src/lib.rs) looks the number up in the same step that moves the money. If the two do not agree, the whole step is undone (error 122). An ordinary payment names an address and nothing else, so there is nothing to look up.

## How it works

1. **The two signatures are Stellar's own.** An ordinary account names Ana's and Ben's keys as signers and asks for both. The key that it was made with counts for nothing after that ([company.mjs](company.mjs)).
2. **The payment is good for three days,** because `validForSeconds` says so. `prepareCheckedPayment` only builds it. (`payPhoneNumber` signs and sends in one go, so it does not fit here.)
3. **It travels as text,** with Ana's signature in it. Whoever changes the text breaks the signature.
4. **Ben adds his signature,** and `submitSigned` sends it. With only one, Stellar does not take it.
5. **After the refusal, Ana looks the number up again.** The three pictures that stand for the supplier are still the same, so it is the same person and not somebody who got the number. The payment is prepared again, for the new wallet.

The least that a program of yours needs, with `ana` and `ben` as keys:

```js
// Monday. `payment` says who pays, which number, which wallet it leads to, and how much.
const prepared = await prepareCheckedPayment({ ...payment, validForSeconds: 3 * 86_400 });
prepared.sign(ana);
const text = prepared.toXDR();

// Wednesday. This throws a MergenError with the reason "failed" when the number has moved.
const signed = TransactionBuilder.fromXDR(text, networkPassphrase);
signed.sign(ben);
await submitSigned(rpcUrl, signed);
```

This short form has one catch, the first row of the table below. That is why the example does one thing more.

## While a payment waits

| What can happen                                            | What it means, and what to do                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Another transaction leaves the account that sends this one | Both have the next number of that account (its sequence number), and Stellar takes each number once. The waiting payment is dead. So Ana's account sends it here and pays the fee, and the company's account stays free for other payments. The money is still the company's, and still needs both signatures. A small account that does nothing else would do as well, and then its own key has to sign too         |
| A second payment waits, with the same sender               | Both have the same number, so only one of them can ever be paid. That is right when one replaces the other. For two invoices, take two senders                                                                                                                                                                                                                                                                       |
| Somebody wants to take it back                             | A signature cannot be taken back. Send anything else from the account that was going to send it, and its number is used up                                                                                                                                                                                                                                                                                           |
| Stellar gets busy                                          | The fee is part of what was signed. This payment offers up to 0.001 XLM for its place in a ledger, a hundred times the minimum. Anybody can offer more later with a [fee bump](https://developers.stellar.org/docs/build/guides/transactions/fee-bump-transactions), without Ana or Ben. What the call itself costs is fixed too, with some room: if Stellar's prices rose above that, only a new payment would help |
| The three days are over                                    | No ledger takes it any more. Prepare a new one                                                                                                                                                                                                                                                                                                                                                                       |
| The link of the number ends                                | A made-up number is linked for a week, and a real one for 30 days. After that Stellar refuses the payment                                                                                                                                                                                                                                                                                                            |
| The company spends the money on something else             | Nothing is set aside for a payment that waits. If too little is left, Stellar refuses it, and only the fee is gone                                                                                                                                                                                                                                                                                                   |
| Ana leaves, and her key is taken off the account           | Her signature does not count any more. Prepare the payment again                                                                                                                                                                                                                                                                                                                                                     |
| A third person signs as well                               | Stellar refuses a payment with a signature that it does not need. It has to be exactly two                                                                                                                                                                                                                                                                                                                           |
| Ana or Ben loses the key                                   | With two keys and two signatures, nobody can pay any more, and nobody can change that. In real life, give three people a key and ask for two of them                                                                                                                                                                                                                                                                 |

And three things for whoever builds this:

- **`submitSigned` follows a payment for as long as a ledger could take it.** For this one that is up to three days, so give your program an end of its own.
- **Leave out `worth`,** the check of the exchange rate. It allows a difference of 5% at most, and a rate can move further in three days.
- **What Stellar keeps stored is no worry.** The record of a number stays for as long as its link, and the contracts for months. Nobody can change the contracts in between, not even us.

## What it is not

- **Not for real money.** It runs on the test network, with test money and a made-up number, and nobody outside has audited the contracts.
- **Not three days long.** The days of the story pass at once. The longest that we have let such a payment wait is half an hour, and then [it was paid](https://stellar.expert/explorer/testnet/tx/5f4433e3b7daac29d9c08eb74b430af1e272bb8dafb6db9eb50c5b54b2141ffa). Stellar does not ask how long a payment has waited: it looks at the end that is written in it, and at the number.
- **No help when the supplier's wallet is stolen.** Whoever has its key can move the number too, and the pictures stay the same. So ask the supplier before you pay a wallet that is new. Without `acceptNewOwner: true`, Stellar refuses a number that came to its wallet less than 7 days ago. The example sets it, because its number is always that new.
- **Not private.** The amount, the note and both wallets are public, like everything on Stellar. The phone number is not in there.
- **Not for money that a custody service holds.** Such a service often signs only transfers of its own, to an address, and then the second look at the end is missing. [fystack-payout](../fystack-payout) is an example of that.

`npm test` checks Ben's program against right and wrong payments. It needs no network.
