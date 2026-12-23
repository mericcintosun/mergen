# @mergenpay/cli

Find the person behind a phone number on Stellar, and pay the number, from a terminal. Everything uses the **test network** and test money.

```sh
npx @mergenpay/cli find +447700900100
```

That is the sample number, which is always linked. There is nothing to install or to set up. Node 22.12 or newer.

```text
Linked to a wallet.
  Pictures  🐢 🎈 🍀  turtle, balloon, clover
  Person    has had this number since 18 December 2026
  Wallet    GCJDXJQD6QJZWE2HU65BKW7GA45W35FZUQX27VZIH3AAJP63MD4H2DU6
            behind this number since 18 December 2026
  Ends      18 March 2027, unless its owner renews it

The person sees the same three pictures. They change if anybody else gets the number.
Nobody was told which number you looked up: only a blinded point left this machine.
```

## Pay

```sh
npx @mergenpay/cli pay +447700900100 1 --test-wallet
```

`--test-wallet` makes a new wallet with free test money, pays from it and forgets it. You see who you are paying and answer yes or no. The payment goes through the pay contract, so Stellar checks inside the payment that the number still leads to the wallet you were shown.

A real phone number works in the same way once its owner has linked it. This needs version 0.3.0, which is not on npm yet: the 0.2.3 there does not find such a number, and its `--json` has no `record.attester`. In the new version, with `--json`, `record.attester` says who vouches for a link: a contract (`C…`) for a real number, and the demo's number service (`G…`) for a made-up one.

To pay from a test wallet of your own, put its secret key into the environment variable `MERGEN_SECRET`. Never type a key into a command: your shell remembers it.

| Option             | What it does                                                                                |
| ------------------ | ------------------------------------------------------------------------------------------- |
| `--asset XLM`      | Pays in XLM and not in dollars (USDC)                                                       |
| `--dollars`        | The amount is in dollars, whatever the asset. Stellar then checks the exchange rate as well |
| `--note "Invoice"` | Up to 64 bytes. Everybody can read it                                                       |
| `--yes`            | Does not ask before paying                                                                  |
| `--json`           | Prints the result as JSON. Everything else goes to standard error                           |
| `--local`          | Asks the services that `pnpm dev` starts in a checkout (`find` only)                        |
| `--attester <url>` | Asks another number service; `--pepper <url>` is its blind lookup service (`find` only)     |

With `--local` or `--attester`, `find` shows what those services answer, on their word: no contract on Stellar is read for it. That is why `pay` takes neither.

| Exit code | Meaning                                                          |
| --------- | ---------------------------------------------------------------- |
| 0         | It worked                                                        |
| 1         | Nobody to pay, or not paid                                       |
| 2         | The command line is wrong, the number is impossible, or no payer |
| 3         | Nobody could be asked, or it is not known how the payment ended  |

`find` never prints the number it was given, also not with `--json`: terminals keep their history.

To use the same calls in an app, see [`@mergenpay/sdk`](../sdk/README.md) and [the integration guide](../../docs/INTEGRATE.md).
