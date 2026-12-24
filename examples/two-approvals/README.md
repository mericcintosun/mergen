# A payment that waits for a second signature

A company's account needs two signatures for every payment: Ana signs on Monday, and Ben on Wednesday. On Tuesday the supplier they want to pay gets a new wallet and moves the phone number to it. An ordinary payment on Stellar still goes through on Wednesday, and the money is in the old wallet, which nobody opens any more. A payment to the number with Mergen stops instead, because Stellar looks the number up once more at the moment when the money would move. The company still has its money, sees that the number leads to a new wallet, and pays that one.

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
    https://stellar.expert/explorer/testnet/tx/97066c1bfd1ae3e68c244e492e96758ea036d82cad054fa7a1938247517f7a53
  The supplier has the number +44 7700 900 594.
  Three pictures stand for the person behind it: headphones, rose, rocket.
    https://stellar.expert/explorer/testnet/tx/edbd119c2dbd05380c7fc261e310d189e3e2c3c34f39e80be153403a3c88bf77

Monday
  Ana prepares 40 XLM for the number, good for three days, and signs.
  One signature is not enough: Stellar does not take the payment yet.
  Ben gets it as text, as if by mail: AAAAAgAAAABvgZbL1Swa… (2060 characters).
  To compare, both sign an ordinary payment of 1 XLM to the address behind the number.

Tuesday
  The supplier changes wallets and takes the number along.
    https://stellar.expert/explorer/testnet/tx/47b0589bf3020f4c862e472d9c4723d42213e0b3b5c64a696c9b5c2cef248090

Wednesday
  Ben's program reads the text, looks the number up, and says not to sign:
    "It pays another wallet than the one the number leads to now."
  He is in a hurry and signs all the same.
  Stellar looks the number up as well, inside the payment, and refuses it:
    "The number leads to another wallet than the payer confirmed."
  Nothing was paid.
    https://stellar.expert/explorer/testnet/tx/f2b92d9c5760c91c9334b2b191508ecf481e3de7f8e312f944535c0fdaeb4cc4
  The ordinary payment looks nothing up. It is in the old wallet, which nobody opens any more.
    https://stellar.expert/explorer/testnet/tx/4cc1bfe13cf1bf29e5e56194bd82a1823d0823c33584fa131dba71ac5545509d
  Ana looks the number up. The pictures are the same: the same person, with another wallet.
  She prepares the payment again and signs. Ben's program has no objection, and he signs too.
    https://stellar.expert/explorer/testnet/tx/dd0fe2fc3e1330f07f853bdbbe160e9a98d6757a5009b7b849281064806a08a6

The balances agree: the old wallet got 1 XLM, and the new one 40 XLM.
```

That was a run on 24 December 2026. It took 34 seconds, and the links lead to its transactions. The refused one is in the public history as well, [as failed](https://stellar.expert/explorer/testnet/tx/f2b92d9c5760c91c9334b2b191508ecf481e3de7f8e312f944535c0fdaeb4cc4). It cost a fee of 0.0009 XLM, which Ana's account paid, and the company nothing.

## A person looks, and the network looks

Ben's program ([check.mjs](check.mjs)) looks the number up by itself and compares the text with the invoice, part by part. That is worth doing, and it costs nothing. It also finds another amount, another number, and a payment that somebody could keep back to have the same invoice paid twice. But Ben can be in a hurry, or sign with a tool that shows no such warning.

What happens at the end does not depend on him, on Ana, or on a server of ours. The payment names the number and the wallet that it led to on Monday. Mergen's [pay contract](../../contracts/pay/src/lib.rs) looks the number up in the same step that moves the money. If the two do not agree, the whole step is undone (error 122). An ordinary payment names an address and nothing else, so there is nothing to look up.

## How it works

1. **The two signatures are Stellar's own.** An ordinary account names Ana's and Ben's keys as signers and asks for both. The key that it was made with counts for nothing after that ([company.mjs](company.mjs)).
2. **The payment is good for three days,** because `validForSeconds` says so. `prepareCheckedPayment` only builds it. (`payPhoneNumber` signs and sends in one go, so it does not fit here.)
3. **It travels as text,** with Ana's signature in it. Whoever changes the text breaks the signature, and then Stellar refuses the payment.
4. **Ben adds his signature,** and `submitSigned` sends it. With only one, Stellar does not take it.
5. **After the refusal, Ana looks the number up again.** The three pictures that stand for the supplier are still the same, so it is the same person and not somebody who got the number. The payment is prepared again, for the new wallet.

This is the least that a program of yours needs. `ana` and `ben` are keys, and `wanted` in [approve.mjs](approve.mjs) shows what belongs in `payment`:

```js
// Monday. `payment` says who pays, which number, which wallet it leads to, and how much.
const threeDays = 3 * 86_400;
const prepared = await prepareCheckedPayment({ rpcUrl, ...payment, validForSeconds: threeDays });
prepared.sign(ana);
const text = prepared.toXDR();

// Wednesday. When the number has moved, this throws a MergenError with the reason "failed". It
// can have another reason as well, so look the number up before you believe that it moved.
const signed = TransactionBuilder.fromXDR(text, networkPassphrase);
signed.sign(ben);
await submitSigned(rpcUrl, signed);
```

This short form leaves out two things that the example does: another account sends the payment, and it has room for what can change. The table says why.

## While a payment waits

| What can happen                                            | What it means, and what to do                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Another transaction leaves the account that sends this one | The transactions of an account are numbered one after the other, and Stellar takes each number once. So the waiting payment is dead, and Ben's program says so. That is why Ana's account sends it here and pays the fee: the company's account stays free for other payments. The money is still the company's, and still needs both signatures. A small account that does nothing else would do as well, and then its own key has to sign too                                                                                                                                                                                                                               |
| There are two payments for one invoice                     | Ben's program takes only the next number of the account that sends it. So two payments that wait at the same time have the same number, and only one of them can ever be paid. If one had a later number, both could be. What the program does not know is whether the first was paid already: look before you sign a second one                                                                                                                                                                                                                                                                                                                                              |
| Two invoices wait at the same time                         | Take two accounts to send them, because each has a next number of its own                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Somebody wants to take it back                             | A signature cannot be taken back. Send anything else from the account that was going to send it, and its number is used up                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| The company or the supplier gets another key               | How many bytes a payment may read and write is part of what was signed, and Stellar works that out exactly. One more key on an account is 44 bytes more. Without room, Stellar [refuses](https://stellar.expert/explorer/testnet/tx/c703213ccf408b998d47fb71fbd925385b0105d944828a7b2b7a197ac577a849) the payment then, although the number never moved. This one has room for six more, and [was paid](https://stellar.expert/explorer/testnet/tx/6806e072bedfa87dcaf04d433ebf26860e89a761dc4474ea13db83d8b9c983ef) after the company and the supplier had got three each                                                                                                    |
| The supplier has a smart wallet                            | Its money is stored for 30 days at a time, and a payment after a day or more has to pay for renewing that. So this one has some room in its fee too, and what it does not need, it does not pay. We sent two payments to a wallet that had rested for two days, both with what they would have needed two days before. One was [refused](https://stellar.expert/explorer/testnet/tx/28f41a024259e2427215fef0acd2acd486de5beedf2f5b3df825955463411e18), and the one with this room was [paid](https://stellar.expert/explorer/testnet/tx/dd20c614a6366aedc867cbac2a18e8823a16f3c7dc47ec224e8d249b1a618dae). If the 30 days run out while a payment waits, only a new one helps |
| Stellar gets busy                                          | The fee is part of what was signed. This payment offers up to 0.001 XLM for its place in a ledger, a hundred times the minimum. Anybody can offer more later with a [fee bump](https://developers.stellar.org/docs/build/guides/transactions/fee-bump-transactions), without Ana or Ben. What the call itself costs is fixed too, with the room for a smart wallet: if Stellar's prices rose above that, only a new payment would help                                                                                                                                                                                                                                        |
| The three days are over                                    | No ledger takes it any more. Prepare a new one                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| The link of the number ends                                | A made-up number is linked for a week, and a real one for 30 days. After that Stellar [refuses](https://stellar.expert/explorer/testnet/tx/2de889507487d18b43c591848e17fca1cff374b221a9fbf90c03f0e3573be39d) the payment                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| The company spends the money on something else             | Nothing is set aside for a payment that waits. If too little is left, Stellar refuses it, and only the fee is gone                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Ana leaves, and her key is taken off the account           | Her signature does not count any more. Prepare the payment again                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| A third person signs as well                               | Stellar refuses a payment with a signature that it does not need. It has to be exactly two                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Ana or Ben loses the key                                   | With two keys and two signatures, nobody can pay any more, and nobody can change that. In real life, give three people a key and ask for two of them                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

And three things for whoever builds this:

- **`submitSigned` follows a payment for as long as a ledger could take it.** For this one that is up to three days, so give your program an end of its own.
- **Leave out `worth`,** the check of the exchange rate. It allows a difference of 5% at most, and a rate can move further in three days.
- **The number and the contracts stay stored:** the record of a number for as long as its link, and the contracts for months. Nobody can change the contracts in between, not even us.

## What it is not

- **Not for real money.** It runs on the test network, with test money and a made-up number, and nobody outside has audited the contracts.
- **Not three days long.** The days of the story pass at once. The longest that we have let such a payment wait is half an hour, and then [it was paid](https://stellar.expert/explorer/testnet/tx/5f4433e3b7daac29d9c08eb74b430af1e272bb8dafb6db9eb50c5b54b2141ffa). What changes with the days is in the table above.
- **No help when the supplier does not move the number.** Mergen follows the number. While it leads to the old wallet, a payment goes there too.
- **No help when the supplier's wallet is stolen.** Whoever has its key can move the number too, and the pictures stay the same. So ask the supplier before you pay a wallet that is new. Without `acceptNewOwner: true`, Stellar refuses a number that came to its wallet less than 7 days ago. The example sets it, because its number is always that new.
- **Not private.** The amount, the note and both wallets are public, like everything on Stellar. The phone number is not in there.
- **Not for money that a custody service holds.** Such a service often signs only transfers of its own, to an address, and then the second look at the end is missing. [fystack-payout](../fystack-payout) is an example of that.

`npm test` checks Ben's program against right and wrong payments. It needs no network.
