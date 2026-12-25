# Pay phone numbers from a custody wallet, with Fystack

A business keeps its money with [Fystack](https://fystack.io), in an MPC wallet: its key is split between several parties and never put together in one place. This example pays people from that wallet by phone number, on Stellar's **test network**. Mergen says which wallet a number leads to, and Fystack sends the money.

**What the payment is.** An ordinary Stellar payment from the custody wallet to the address that the number leads to at that moment. It does **not** go through Mergen's pay contract, because on Stellar, Fystack signs only withdrawals of its own. So the check that the pay contract makes inside every Mergen payment does not happen here: a number that is moved or turned off after the last lookup is still paid at the old address. The program makes that gap small. It looks every number up when it reads the list, and again right before it asks Fystack for the money, and it pays only when both lookups found the same person in the same wallet. While a payment waits for somebody's approval, it reads the number again every half minute, and says not to approve the payment once the number leads somewhere else. After the approval nobody looks again. In [two-approvals](../two-approvals), where a payment waits for a second signature, Stellar itself does.

## Run it

1. Make an API key in Fystack's sandbox dashboard, [enterprise-sandbox.fystack.io](https://enterprise-sandbox.fystack.io/), as an HMAC key. The secret is shown once.
2. Copy `.env.example` to `.env` and put the key and the secret there.
3. Then:

```sh
npm install
npm run setup              # once: an MPC wallet, its Stellar test address, free test XLM
npm start -- --dry-run     # looks everybody up and sends nothing (needs no key)
npm start                  # pays
```

`npm run setup` makes the wallet, finds its Stellar address and the XLM asset, and asks Stellar's Friendbot for free test XLM. It writes what it found to `.env.wallet`, and the next run uses the same wallet. To use a wallet of your own, put `FYSTACK_WALLET_ID` in `.env` and run the setup again.

**Approve the payment.** A new wallet of Fystack's holds its withdrawals until somebody approves them: in the dashboard, open **Approvals**, then **Review**, then **Approve**. The button stays grey until your Fystack account has two-factor login, which is under its security settings. The program waits up to ten minutes for each payment, one after the other. After that, run it again whenever you like: it goes on with the same payment.

**Nobody is paid twice.** Every line of [people.csv](people.csv) has a reference, and `payouts.json` keeps what was asked for under each one. The next run follows a payment that is still open, and leaves one alone that is paid or that a person refused. It asks anew only when nothing was made: after a payment that failed, or after a request that Fystack or its policy refused at once. To pay somebody again, write a new line with a new reference: a line that is changed later is not a new payment, and the program says so.

The key that Fystack knows a request by is made from the reference. So when an answer is lost on the way, the next run asks again with the same key, and Fystack gives back the withdrawal that it has instead of making a second one. Fystack does that for 24 hours. After that the program does not ask by itself any more, and says what to look for in the dashboard. Fystack keeps a refusal in the same way, so the next request for that line gets a new key. And if `payouts.json` is lost and the line is changed as well, Fystack refuses the old key with other details, and the program says that a new payment needs a new reference.

A line that cannot be read stops the whole payout before anything is sent, and the program says which one it is. The list has the sample number, +44 7700 900 100, which is linked until 18 March 2027, and +44 7700 900 199, which nobody has linked, so you see both answers. Each line pays 1 test XLM.

Exit codes: 0 done, 1 something failed, 2 not configured, 3 a payment waits for approval. Without `.env` both programs say what is missing, send nothing and stop with 2.

From a checkout of this repository, `node examples/run.mjs fystack-payout` runs the payout against the packages of the checkout, in a copy of this folder. Run the setup here first. `.env`, `.env.wallet` and `payouts.json` stay here: the copy only gets links to them.

## The settings

| Name                      | Written by | What it is                                                   |
| ------------------------- | ---------- | ------------------------------------------------------------ |
| `FYSTACK_API_KEY`         | you        | The API key from the sandbox dashboard                       |
| `FYSTACK_API_SECRET`      | you        | Its secret. Never commit it, print it or put it in a command |
| `FYSTACK_WALLET_ID`       | setup      | The MPC wallet that pays. Yours, if you set it in `.env`     |
| `FYSTACK_STELLAR_ADDRESS` | setup      | That wallet's address on Stellar's test network              |
| `FYSTACK_XLM_ASSET_ID`    | setup      | Fystack's id for XLM on its Stellar test network             |

git ignores `.env`, `.env.wallet` and `payouts.json`. Neither program prints the key or the secret, and an answer from Fystack that contains one of them is shown with it hidden.

## What is real

- **It has run.** On 21 December 2026 an earlier version of this code made an MPC wallet in Fystack's sandbox and asked it to pay the sample number. The payment waited for an approval in the dashboard, got it on 22 December, and reached the number's wallet: [the payment on Stellar](https://stellar.expert/explorer/testnet/tx/49152c6ed7d349309d31e244c368e7b99a5d1fac79abfde413500d95b6375907).
- **Asking twice was tried there too,** with this version, on 22 December. Fystack refused more XLM than the wallet has, and took the line with a smaller amount. Then `payouts.json` was deleted and the same line asked for again: Fystack gave back the withdrawal that it had, and made no second one.
- **Fystack's sandbox:** the MPC wallet, its address, the withdrawals and their approvals. Fystack's MPC nodes sign each payment.
- **The payments:** real transactions on Stellar's test network, with test XLM, which has no value.
- **The lookups:** Mergen's public demo, like the other examples. The numbers are made up.

## The limits

- **No check inside the payment,** as above. A number that moves after the last look, or while the program is not running, is still paid at the old address.
- **XLM only.** Test dollars would need a trustline on the custody wallet and on every recipient.
- **Accounts only.** A person with a smart wallet (a contract account) is skipped: a custody withdrawal is a classic payment, which reaches only an account. Mergen's own payments reach both.
- **The sandbox only.** The program has no setting for Fystack's production API or for Stellar's main network.
- **The Stellar address type is not in Fystack's documentation.** Setup asks for the address with the type that Fystack's XLM asset names, then without a type, then by adding XLM to the wallet. If all three fail, it prints what Fystack answered and what to do in the dashboard: add Stellar Lumens (XLM) on Stellar Testnet to the wallet, copy its deposit address and put it in `.env` as `FYSTACK_STELLAR_ADDRESS`.
- **A refusal is the approver's to make.** The program says when a payment should not be approved any more, but it cannot take one back. Fystack's release notes name a request that cancels a withdrawal, and its API reference does not say how to make it. Cancel in the dashboard.

## The files

- [fystack.mjs](fystack.mjs): the request signer and a small client, with `fetch` and `node:crypto`. No package of Fystack's.
- [people.mjs](people.mjs): reads people.csv.
- [decide.mjs](decide.mjs): whether to pay one person, from the two lookups, and whether a payment that waits should still be approved.
- [journal.mjs](journal.mjs): what was asked for already, in `payouts.json`, and the key of each request.
- [setup.mjs](setup.mjs) and [payout.mjs](payout.mjs): the two programs.
- [payout.test.mjs](payout.test.mjs): `npm test`, with no key and no network. The signer is checked against a signature worked out by hand from Fystack's documented rule.
