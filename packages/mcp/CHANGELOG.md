# Changelog

## 0.2.3

- The second of two payments in a row goes through even when the server that simulates it has not seen the first one. The fix is in `@mergenpay/sdk` 0.2.3.
- `stop` also takes away a budget that was made with `--from`: your own wallet signs that, as it did for the setup.
- After a payment that failed in its ledger the assistant hears "Not paid": the network fee is gone. Before, it heard "Nothing was sent".

## 0.2.2

- Two payments in a row, and the budget right after the test wallet is made, no longer fail because a server of Stellar's that is a ledger behind gives out a sequence number that is used up. The fix is in `@mergenpay/sdk` 0.2.2.

## 0.2.1

- The help and the messages name the command as people type it: `npx @mergenpay/mcp`.
- `--version`, or `-v`, prints the version.
- An option that it does not know gets the help and exit code 2, and no longer a message from Node's parser.

## 0.2.0

The first version: four tools for an AI assistant, and a budget that Stellar enforces.
