# Changelog

## 0.3.1

- `setup`, right after it has made the test wallet that the budget is paid from, no longer fails because a server that is a ledger behind does not know that wallet yet. The fix is in `@mergenpay/sdk` 0.3.1.
- One slow server of Stellar's no longer holds a look-up or a payment up, which is a fix in the SDK too. Asking how a payment ended has an end after 15 seconds.
- A payment that went through is not forgotten when the host stops waiting while the server still reads what is left of the budget. Before, `payment_status` knew nothing of it then, and the next `pay_person` made it a second time. That reading counts into the 40 seconds now.
- While the server runs, no other payment goes out until it is known how the last one ended. Before, a question to `payment_status` that Stellar did not answer was enough to forget a payment that may have been made, and the next `pay_person` could make it a second time.

## 0.3.0

- The assistant can pay real phone numbers, now that a contract vouches for them in our place. Version 0.2.3 does not find those.
- `setup` makes the budget by whoever vouches for its people. Real and made-up numbers have different ones, so it refuses a mix, before a key or a wallet is made.
- Who vouches for a number, `setup` works out on your computer, from the number. No answer of a lookup says it: the budget keeps it for as long as it runs, and the assistant pays whoever that one names.
- A budget from before with a real number in it goes on by the old link, until that ends. Take it away with `stop` and set it up again.

## 0.2.3

- The second of two payments in a row goes through even when the server that simulates it has not seen the first one. The fix is in `@mergenpay/sdk` 0.2.3.
- `stop` also takes away a budget that was made with `--from`: your own wallet signs that, as it did for the setup. It asks Stellar whose budget it is, so a key that an unfinished setup has left behind is not used for it.
- `setup --from` takes an address and nothing else. Before, a secret key that was typed there by mistake came back in the error message.
- When you paste something else than the signed transaction, `setup` and `stop` say what is wrong with it. Before, they said that the wallet had refused.
- After a payment that failed in its ledger the assistant hears "Not paid", and that the network fee is gone. Before, it heard "Nothing was sent".

## 0.2.2

- Two payments in a row, and the budget right after the test wallet is made, no longer fail because a server of Stellar's that is a ledger behind gives out a sequence number that is used up. The fix is in `@mergenpay/sdk` 0.2.2.

## 0.2.1

- The help and the messages name the command as people type it: `npx @mergenpay/mcp`.
- `--version`, or `-v`, prints the version.
- An option that it does not know gets the help and exit code 2, and no longer a message from Node's parser.

## 0.2.0

The first version: four tools for an AI assistant, and a budget that Stellar enforces.
