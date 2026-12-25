# Changelog

## 0.3.1

- `mergen pay`, right after it has made its test wallet, no longer fails because a server that is a ledger behind does not know the wallet yet. The fix is in `@mergenpay/sdk` 0.3.1.
- One slow server of Stellar's no longer holds `find` and `pay` up. This fix is in the SDK too.
- Asked with `--attester` or `--local`, `mergen find` says of a practice number that its login was a pretend one and proves nothing. With `--json`, `practice` is `true` then.

## 0.3.0

- `mergen find` and `mergen pay` work with real phone numbers, now that a contract vouches for them in our place. Version 0.2.3 does not find those: it says that nobody has linked them.
- `mergen find --json` says in `record.attester` who vouches for a link.
- `mergen find --local` finds real numbers of the local app as well.

## 0.2.3

- `mergen pay`, right after it has made its test wallet, goes through even when the server that simulates the payment has not seen the wallet's dollars yet. The fix is in `@mergenpay/sdk` 0.2.3.
- After a payment that failed in its ledger it says "Not paid": the network fee is gone. Before, it said "Nothing was sent".

## 0.2.2

- `mergen pay` no longer fails right after it has made its test wallet because a server of Stellar's that is a ledger behind gives out a sequence number that is used up. The fix is in `@mergenpay/sdk` 0.2.2.

## 0.2.1

- The help names the command as people type it: `npx @mergenpay/cli`.
- The help lists `--local` and `--attester` under `find`, the only command that takes them.
- `--version`, or `-v`, prints the version.
- The README shows the wallet line as the tool prints it.

## 0.2.0

The first version on npm.

- `mergen find` and `mergen pay` work without any settings, against the public demo on the test network.
- Results in plain words, or as JSON with `--json`.

What came before is in the [changelog of the project](https://github.com/mericcintosun/mergen/blob/main/CHANGELOG.md).
