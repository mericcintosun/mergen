# Contributing

Thanks for looking. Mergen is a small project, and the bar for a change is simple: it does what it says, it is tested, and it keeps the rules in [AGENTS.md](AGENTS.md). Everybody who takes part keeps to the [code of conduct](CODE_OF_CONDUCT.md).

- [Set up](#set-up)
- [Find your way](#find-your-way)
- [Test a change](#test-a-change)
- [Open a pull request](#open-a-pull-request)
- [Release the packages](#release-the-packages)

## Set up

You need Node 24 or newer and pnpm. The hosts and CI run on Node 24, so a newer one brings a warning with every command. Rust and the Stellar CLI are needed only for the contracts.

```sh
pnpm install
pnpm dev          # the web app on http://localhost:5173, and the three services
```

The first `pnpm dev` prepares this machine for Stellar's test network by itself. It makes an attester key of your own, gets test money for it, and writes two local files that git ignores. No account, no key from anybody, no real money.

Your copy works with the **sandbox**: our contracts on the test network, under an attester of your own. You do not have to deploy anything, unless you change a contract:

```sh
pnpm chain:deploy          # contracts of your own; rewrites contracts/deployments/sandbox.json
pnpm chain:setup           # points this machine at them (`pnpm dev` does it too)
```

## Find your way

| You want to change…                                | Look in                                                              | Its own guide                                      |
| -------------------------------------------------- | -------------------------------------------------------------------- | -------------------------------------------------- |
| A screen of the app                                | `apps/web/src/features`                                              | [apps/web](apps/web/README.md)                     |
| What the app does, or when                         | `apps/web/src/state`: `machine` decides, `effects` do                | [apps/web](apps/web/README.md#how-the-state-works) |
| A word on a screen                                 | `apps/web/src/i18n`, in every language                               | [apps/web](apps/web/README.md#words)               |
| A page of the site                                 | `apps/web/src/pages`                                                 | [apps/web](apps/web/README.md)                     |
| What an app can do with Mergen                     | `packages/sdk`                                                       | [packages/sdk](packages/sdk/README.md)             |
| The wallet that opens with a fingerprint           | `packages/passkey`                                                   | [packages/passkey](packages/passkey/README.md)     |
| Whose number it is, how it is paid, payments later | `contracts/directory`, `contracts/pay`, `contracts/mandate`          | [contracts](contracts/README.md)                   |
| How a person's own number is proved                | `circuits`, `packages/telegram-proof`, `contracts/telegram-attester` | [circuits](circuits/README.md)                     |
| Who may link a number, rates, lookups              | `services/attester`, `services/pepper`, `services/bridge`            | Each has a README                                  |

How the parts work together is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

Three things cannot be changed without breaking something for people who use Mergen already: the list of pictures ([packages/core/src/pictures.ts](packages/core/src/pictures.ts)), the three strings that make a wallet from a passkey ([packages/passkey/src/derive.ts](packages/passkey/src/derive.ts)), and the circuit for real numbers ([circuits/telegram-number](circuits/telegram-number/src/main.nr)). The first two files say so, and tests hold them. The circuit's key is built into a contract that nobody can change: `pnpm circuit:check` compares the two, and [AGENTS.md](AGENTS.md#the-circuit-and-its-contract) says what a change takes.

## Test a change

What CI runs, for every pull request:

```sh
pnpm exec prettier --check .
pnpm lint
pnpm typecheck
pnpm test                             # every workspace; the first run fetches 17 MB for the prover
pnpm circuit:check                    # the circuit is the one that the prover runs and the contract checks
pnpm build
node examples/run.mjs --check         # packs the packages and installs them into each example
node examples/run.mjs --lint          # what an npm user would get: files, entry points, types
node examples/check-guide.mjs         # the programs in docs/INTEGRATE.md are the ones in examples/
cd contracts && cargo fmt --all -- --check && cargo clippy --all-targets --locked -- -D warnings && cargo test --locked
```

It also opens every page of the production build in a browser: `E2E_TARGET=build pnpm --filter @mergenpay/web exec playwright test pages`, after `pnpm build`.

One workspace at a time: `pnpm --filter @mergenpay/sdk test`.

These need the test network, so no change has to pass them in CI. Run the ones your change touches, with `pnpm dev` in another terminal:

```sh
pnpm --filter @mergenpay/web e2e         # the app in a real browser: desktop, phone, reduced motion (about 20 minutes)
pnpm chain:proof                      # link, pay, move, standing order and unlink, with a link to every transaction
pnpm chain:telegram                   # a number of one's own, with a pretend Telegram; after `pnpm build:packages`, without `pnpm dev`
pnpm chain:practice                   # the practice login, with the contracts of the public site; the same two notes
pnpm chain:orders --dry               # which standing orders are due; without --dry it makes the payments, without `pnpm dev`
pnpm --filter @mergenpay/passkey e2e     # passkeys in Chromium's virtual device
node examples/run.mjs quickstart      # one example against the packages as they are here; it builds them, so without `pnpm dev`
```

The first browser test needs Chromium once: `pnpm --filter @mergenpay/web exec playwright install chromium`.

After a change to a contract: `pnpm chain:verify` compares the code on Stellar with this checkout, and will say "differs" until it is deployed again. Commit the rewritten file in `contracts/deployments` together with the change.

## Open a pull request

What reviewers check:

- **The rules in [AGENTS.md](AGENTS.md).** The short version: the interface uses everyday words only, in every language. A phone number never reaches a URL, a title, a log, or a place where somebody can read it. Secret keys are not stored. The docs claim only what the running code does.
- **Tests that can fail.** A test for new behaviour must fail without the change.
- **One thing at a time**, with a title that says what changes for the person or the caller.
- **The test network by default.** The only code that can touch the main network is `scripts/mainnet`, and a maintainer runs it by hand. Please do not run it, and do not add a flag that changes the network anywhere else.
- **Made-up phone numbers only**, in code, tests, pictures and docs: +44 7700 900 000 to 999, and +1 212 555 0100 to 0199 where a test stands for somebody's own number.

Commits have a short subject with a scope, which says what is true after the change: `feat(sdk): pay a person in one call`, `fix(web): …`, `docs: …`. The body says why, when the diff does not.

Bugs and ideas: open an issue. Security problems: [SECURITY.md](SECURITY.md), and no public issue please.

## Release the packages

For maintainers: [packages/README.md](packages/README.md) has the steps. In short, a release is the GitHub workflow **Release the packages** ([release.yml](.github/workflows/release.yml)), started by hand. It runs every test, packs the packages, and is a dry run unless the box is unticked. No npm token is stored anywhere. Only the very first version of a package is published from a laptop.

Please do not publish anything, and do not raise a version in a pull request, without a maintainer asking for it.
