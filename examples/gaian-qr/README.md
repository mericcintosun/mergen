# Paid by number, spent at a QR code

Somebody pays your phone number in dollars, and you spend them at a shop's payment QR code in Brazil. The first half is Mergen. The second is [Gaian](https://developer.gaian.network), a service that pays local QR codes, such as PIX in Brazil and VietQR in Vietnam, with dollars on Stellar: the shop gets its own money.

**It has run, from start to end.** On 23 December 2026 ten test dollars came to a made-up number ([the payment](https://stellar.expert/explorer/testnet/tx/51836404a6c1f1fe712b4e0d52d4db0ebf922a0683bd144a5f033b02f2dfac45)), and the wallet behind it paid a PIX code of 25 reais with 4.79 of them ([the payment](https://stellar.expert/explorer/testnet/tx/77cab984363b3534a7506dc375cd5e9b5053af15b2c125b3cdbb8c010585e7f5)). Gaian found that one on Stellar and completed the order.

Everything runs on Stellar's **test network**, with test money and a made-up number, against Gaian's **sandbox**. You need a sandbox key of Gaian's ([how to get one](https://developer.gaian.network/self-serve/api-keys)).

```sh
cp .env.example .env    # then write your sandbox key and secret into .env
npm install
npm run setup           # once: a sandbox user, with made-up KYC details
npm start
```

From a checkout of this repository: `node examples/gaian-qr/setup.mjs` once, then `node examples/run.mjs gaian-qr`.

## What it does

1. Makes two wallets on the test network, with free test money (`createGuestKeys`).
2. Links a made-up number to the first one, from the public demo (`claimDemoNumber`). The demo hands out 30 numbers an hour to one address.
3. The second wallet pays that number 10 test dollars through Mergen's pay contract (`payPhoneNumber`), which checks inside the payment that the number still leads to the first wallet.
4. The first wallet asks Gaian for a quote for the sandbox QR code of Gaian's docs, a PIX code for 25.00 BRL, and places the order. Gaian answers with an unsigned Stellar transaction.
5. [check.mjs](check.mjs) reads that transaction before anything is signed. It has to be exactly one payment of Circle's test dollar, of the order's amount, from the first wallet to Gaian's deposit address, with the order's memo. It must not be able to land after the order expires, and it may have no other condition: one of them could leave the wallet unable to send anything ever again. Otherwise nothing is signed.
6. The first wallet signs it and sends it to Stellar. Gaian checks the payment on Stellar, and the program waits until the order is completed or has failed.

Every step prints one line, with a link to each of the two payments on stellar.expert.

## What is real, and what is simulated

| Part                                                             | Status                                                                                                                         |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| The two wallets, the link, the payment to the number             | **Real** transactions on the test network, with test money                                                                     |
| The payment to Gaian                                             | **Real**, on the test network: an ordinary payment to Gaian's deposit address with Gaian's memo, not through Mergen's contract |
| Gaian's quote, its order and its check of the payment on Stellar | **Real** answers of Gaian's sandbox                                                                                            |
| The reais for the owner of the QR code                           | **Simulated**: the sandbox pays nobody                                                                                         |
| The KYC that Gaian asks of every payer                           | **Simulated**: made-up test details, as Gaian's docs ask for in the sandbox                                                    |

## The key

`.env` holds `GAIAN_API_KEY` and `GAIAN_API_SECRET`. The program reads them from that file only, signs every request with them ([gaian.mjs](gaian.mjs), with `node:crypto` and `fetch` and no package of Gaian's), and never prints them. git ignores `.env`, and `gaian-user.json`, where setup keeps the id of the sandbox user.

The signature is base64url **with** the `=` at the end. Node's `digest("base64url")` drops it, and Gaian answers 401 to that, so `gaian.mjs` changes `+` and `/` by hand.

Exit codes: 0 done, 1 failed, 2 not set up. Without `.env` the program says what is missing, sends nothing and ends with 2.

`npm test` checks the signature against values worked out with `openssl`, as Gaian's docs do it, and the reading of the transaction against good and bad ones. It needs no key and no network.
