# Contributing

Thanks for looking. Mergen is a small project, and the bar for a change is simple: it does what it says, it is tested, and it keeps the rules in [AGENTS.md](AGENTS.md).

## Set up

You need Node 24 and pnpm 10. Rust and the Stellar CLI are needed only for the contracts.

```sh
pnpm install
pnpm dev          # web app on http://localhost:5173, three local services, records on Stellar testnet
```

The first `pnpm dev` prepares this machine for Stellar testnet on its own: it makes a throwaway attester key, gets test money from Friendbot and writes two local settings files that git ignores. No account, no key from anyone, no real money.

## Before you open a pull request

Run what CI runs:

```sh
pnpm exec prettier --check .
pnpm lint
pnpm typecheck
pnpm test
pnpm build
cd contracts && cargo fmt --all -- --check && cargo clippy --all-targets --locked -- -D warnings && cargo test --locked
```

If you changed what a user sees or how a payment or a link works, also run the end-to-end trail. It uses Stellar testnet, so it is not part of CI:

```sh
pnpm dev                              # in one terminal
pnpm --filter @mergen/web e2e         # in another
```

## What reviewers check

- **The rules in [AGENTS.md](AGENTS.md).** The short version: the interface uses everyday words only, a phone number never reaches a URL, a title, storage or a log, secret keys stay in memory, and the docs claim only what the running code does.
- **Tests that can fail.** A test for new behaviour must fail without the change.
- **One thing per pull request**, with a title that says what changes for the user or the caller.
- **Testnet by default.** The only code that can touch the main network is `scripts/mainnet`, which a maintainer runs by hand. Please do not run it, and do not add a flag that changes the network anywhere else.

## Commits

Short, imperative subject with a scope, as in the history: `feat(sdk): …`, `fix(web): …`, `docs: …`, `test(web): …`, `chore: …`. Say why in the body when the reason is not obvious from the diff.

## Reporting a problem

Bugs and ideas: open an issue. Security problems: see [SECURITY.md](SECURITY.md) and do not open a public issue.
