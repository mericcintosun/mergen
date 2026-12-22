# Changelog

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
