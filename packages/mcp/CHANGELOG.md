# Changelog

## 0.2.2

- Two payments in a row, and the budget right after the test wallet is made, no longer fail because a server of Stellar's that is a ledger behind gives out a sequence number that is used up. The fix is in `@mergenpay/sdk` 0.2.2.

## 0.2.1

- The help and the messages name the command as people type it: `npx @mergenpay/mcp`.
- `--version`, or `-v`, prints the version.
- An option that it does not know gets the help and exit code 2, and no longer a message from Node's parser.

## 0.2.0

The first version: four tools for an AI assistant, and a budget that Stellar enforces.
