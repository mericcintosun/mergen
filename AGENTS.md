# Rules for contributors and coding agents

Read [README.md](README.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) first. The rules below are not style preferences: tests and reviews check them, and breaking one is a bug.

## Commands

Run everything from the repository root with pnpm 10 and Node 24.

```sh
pnpm install                       # install every workspace
pnpm dev                           # first run sets this machine up on Stellar testnet (scripts/chain-setup.mjs),
                                   # then: web app on 5173, Workers on 8791 (bridge), 8792 (attester), 8793 (pepper)
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm exec prettier --check .
pnpm --filter @mergenpay/web e2e      # Playwright on real testnet: desktop, phone and reduced motion
pnpm --filter <workspace> <script> # run one workspace, e.g. pnpm --filter @mergenpay/web test
cd contracts && cargo test         # Soroban contract tests

pnpm chain:proof                   # with `pnpm dev` running: move, standing order and unlink on testnet, with explorer links
pnpm chain:telegram                # a real number's way on testnet, with a pretend Telegram: link, payment, refusals, unlink
pnpm chain:practice                # the practice login on the public demo: link, payment, and why its public key does no harm
pnpm circuit:check                 # builds the circuit and compares it with what the prover runs and the contract checks
pnpm chain:verify                  # builds the contracts and compares them with the code on Stellar; reads only
                                   # (needs Rust 1.96.0, wasm32v1-none and the Stellar CLI; without them: the last local build)
pnpm chain:keepalive               # extends how long testnet stores the contracts; needs no key of this project
pnpm chain:orders                  # makes the payments of standing orders that are due; needs no key of this project
                                   # (`demo` for the public site; with --dry it only says what is due)
pnpm contracts:build               # optional: build the contracts without comparing them
pnpm chain:deploy                  # optional: deploy a sandbox of your own to testnet (needs Rust and the Stellar CLI)
pnpm mainnet:rehearse --yes        # the main-network launch, rehearsed on testnet; never run `pnpm mainnet` as an agent
```

- Port 8787 is not used by this project. Keep the ports above.
- Add a dependency only to the workspace that needs it, with `pnpm --filter <workspace> add <pkg>`, on its latest stable version (no beta, rc or canary).
- **One exception: the proof tools.** `packages/telegram-proof` has `@noir-lang/*` at exactly `1.0.0` and `@aztec-foundation/bb.js` at exactly `6.1.0`. The checker inside the contract is the crate `ultrahonk_soroban_verifier` at exactly `0.2.0-beta.1`, with `soroban-sdk` 30.0.0. It was written for the proofs of these two. Any other version gives other proofs or another key, and the contract on Stellar refuses them. Never raise one of them alone, and never without [a new contract](#the-circuit-and-its-contract). `bb.js` runs as WebAssembly only: never its native program, and with no download from Aztec's servers while the app runs. Nobody outside has checked this set, and the curve under the proofs [has been called insecure](SECURITY.md#known-and-not-solved-yet). So real numbers are a trial on the test network, not for real money.
- pnpm's settings are in `pnpm-workspace.yaml`; there is no `.npmrc`. A dependency that wants to run an install script is named under `ignoredBuiltDependencies` there.
- The `overrides` in that file leave out the parts of Stellar Wallets Kit for wallets the app does not offer. Import the kit's single wallet modules only, as `apps/web/src/state/wallets/kit.ts` does; a new wallet may need its override removed. `pnpm audit` has to stay clean.
- Add shadcn/ui components with the CLI: `pnpm dlx shadcn@4.24.1 add <component> -c apps/web`. Compose and theme them; do not fork them.

## Where things go in the web app

| Folder                    | What belongs there                                                                         |
| ------------------------- | ------------------------------------------------------------------------------------------ |
| `apps/web/src/app`        | The router and the two layouts                                                             |
| `apps/web/src/pages`      | The site: landing, how it works, privacy, not found                                        |
| `apps/web/src/features`   | The app's screens, one folder per thing a person does                                      |
| `apps/web/src/components` | `brand` (Mergen's own pieces), `site` (shared by site pages), `ui` (shadcn, do not edit)   |
| `apps/web/src/state`      | The state: `machine` decides, `effects` do, `wallets` hold keys                            |
| `apps/web/src/i18n`       | Every word a person can read, one folder per language, and the rules those words must keep |

A screen reads `state` and calls `actions` (`useMergen()`); it never calls the SDK. The machine is a pure reducer and never waits, fetches or fakes progress. An effect reports real results as events.

## Language

- The repository is English: code, comments, tests and docs. The exceptions are [docs/GUIDE.es.md](docs/GUIDE.es.md) and [docs/GUIDE.tr.md](docs/GUIDE.tr.md), the Spanish and the Turkish twin of [docs/GUIDE.md](docs/GUIDE.md): change the three together. The Turkish one tells a story of its own under "Who it helps", between a sister and a brother.
- The site and the app speak English, Spanish and Turkish. Every word is in `apps/web/src/i18n/en`, `apps/web/src/i18n/es` and `apps/web/src/i18n/tr`; nothing a person can read is written in a component. The types make a missing entry a compile error, and `apps/web/src/i18n/copy.test.ts` runs the word rules on every language. The Spanish is that of Latin America, with "tú".
- A site page has an address per language (`/`, `/es` and `/tr`; `/privacy`, `/es/privacy` and `/tr/privacy`). The app's addresses are shared. The first visit follows the browser; a choice made by hand is remembered.
- No sentence may depend on the ending of what is filled in: Turkish puts endings on names and amounts, so `{{name}}` stands apart. Nor on its gender or its number, which Spanish words would have to agree with.
- The product name is Mergen in every language.

## The frontend is simple

Rule one: an ordinary person must understand every screen in five seconds and never meet a technical word, an address, a code or a hash. Technical depth belongs in [README.md](README.md) and `docs/`, never in the UI. This holds for the site pages and for the app.

- Never show in the UI: code, commands, JSON or QR codes; wallet addresses or their endings; transaction hashes or ledger numbers; identicons; a technical activity log; step names that describe internals. The Activity tab is not such a log: it is a plain list of what happened, in everyday words, and each row opens its page with "View on Stellar". One exception: the text that "Share" puts on the clipboard has the address a wallet needs, because the payer's wallet asks for it.
- Never use these words in UI text: blockchain, on-chain, ledger, hash, transaction ID, contract, Soroban, SEP, federation, protocol, identifier, blind or blinded, BLS, key, keypair, secret, signature, proof, zero-knowledge, circuit, attester or attested, pepper, bridge, record store, stand-in, Horizon, Friendbot, testnet, lookup service, oracle, USDC, API, SDK, CLI, or "verified" on its own. The Spanish and the Turkish list are in the word test. They are fine in code, package names and docs.
- Use everyday words instead: phone number, wallet, Stellar wallet, link, turn off, move, pay, send, receive, demo, test money, dollars ("$"), XLM, "View on Stellar".
- The word test and the end-to-end tests (`apps/web/e2e/kit.ts`) both carry the word list. Change them together with this file.
- Sentence case everywhere. No uppercase, letter-spaced labels. Sentences of at most about 14 words.
- One primary button per screen: exactly one filled shadcn `Button` (the default variant) in the page content or in the open dialog. Everything else is secondary, outline, ghost or link. The site header's "Try the demo" button steps back to an outline while a page's own primary button is on screen.
- Every result says what happened, says "Nothing was sent" where that is true, and says what to do next. A toast is never the only copy of a result.
- Do not claim a time ("in under a minute") that has not been measured.

## The phone number

- Never put a phone number in a URL of the site or the app, a page title, a cookie, `localStorage`, `sessionStorage` or IndexedDB in a form that somebody can read. The app's title is always "Mergen"; the site pages have fixed titles.
- One thing about it may stay on the device: the note that the person's own wallet has sealed (`apps/web/src/state/device.ts`). Only their fingerprint opens it. It holds the number they linked and the marks of the people they paid, so that the app can say "the same person as last time" on the next visit.
- No route carries a number. The app has three routes, `/app` (My number), `/app/pay` (Pay) and `/app/activity` (Activity). On first load the route decides which tab is open; after that the tab and the route follow each other.
- Never log a phone number, an identifier or a request URL, in the browser or in a service. Worker observability stays off.
- In-app lookups send the number only in a POST body (server path) or not at all (blind path).
- The SEP-0002 lookup (`GET /address?q=…`) is the one place a number arrives in a query string, because the standard defines it so. Only outside wallets use it. For the check that runs after an unlink, the app asks the same question with `POST /address` and a JSON body.

## Secret keys

- The keys of the test wallets live in the module-level vault (`apps/web/src/state/wallets/key-vault.ts`). They never enter React state, are never logged, serialised or stored, and disappear when the tab closes.
- A wallet made in the app is opened by a passkey (`packages/passkey`). Its key is worked out again from the passkey every time, and is never stored, also not encrypted. A passkey that gives no secret gets a smart wallet, a contract that checks its signature; that key never leaves the passkey.
- Scripts that need a testnet key make a random one and discard the secret when they are done. Never commit a secret key, a `.dev.vars` or a `.demo.vars` file.

## Honesty

- The app and the docs claim only what the running code does.
- The screens carry no demo badge. The ⋯ menu in the app header has "About this demo", which opens a plain dialog saying that this is a demo with test money, and where the link is kept and for how long. Where a person can link their own number, it has one more sentence, about real numbers. The site says the same in its own words: the note under the hero button, the footer line, the questions on "How it works" and the Privacy page. That dialog is the only label of its kind: no "Simulated" chip or tooltip on individual elements.
- A practice number never passes for a real one. Where a real number says that Telegram has confirmed it, a practice number says that it is one and that its login was a pretend one: to its owner, and to whoever looks it up or pays it. The page of that login says first of all that it is not Telegram, and it never looks like Telegram.
- Things that are not built yet are labelled "Coming later", in plain words.
- No claim of mainnet or real money, except the facts that the launch left in `contracts/deployments/mainnet.json`, which the landing page shows as they are; the demo and the app use test money. No claim of security or privacy that the demo does not deliver. Linking or paying with a person's own wallet works on the test network only, and the copy beside that choice says so. The interface never calls the project open source (the word test checks it); the docs say what is true: the code is public under the MIT licence ([LICENSE](LICENSE)).
- For real numbers, say that everybody has to trust Telegram, and nobody has to trust us. Say what is left too: Telegram can find out the wallet, our page has to be honest at the moment of linking, nobody outside has checked the circuit or the checker as we use it, and the curve under the proofs [has been called insecure](SECURITY.md#known-and-not-solved-yet). Say that it is a trial on the test network, not for real money. Never call it the first of its kind, or secure.
- The full list of what is real, simulated and planned is in [README.md](README.md#what-is-real-simulated-and-planned). Every stub also says so in a code comment.
- Never fake a delay, a step, a count or a result. The figures on the site pages are drawings of the product, not results: they make no network calls, use demo numbers, and the ones that can be pressed are labelled "Illustration". The film is a recording of the running app.
- The guide in the app ticks a step only when a real result came back.

## Phone numbers in this repository

- Use only fictional numbers from +44 7700 900 000 to +44 7700 900 999. Only the tests of where that range ends also name the number just before it and the one just after it. The sample payee is +44 7700 900 100. A test of another country's format uses that country's own numbers for fiction, such as +1 212 555 0100 to 0199.
- No real person's phone number anywhere: not in code, tests, fixtures, screenshots or docs.
- A person may link a number of their own on the test network. They log in with Telegram, their own device makes a proof, and a contract that nobody has a key to checks it. **No service of ours sees a real number when it is linked, and none can vouch for one.** Keep it that way: no route takes Telegram's answer, no key of ours signs for a number outside the demo's range (the practice login below has a key that everybody knows, and counts for its hundred numbers only), and where a device cannot make the proof, no server makes it instead.
- A test of that way uses the American numbers above. The demo's range never takes it: nobody has a Telegram account with those, so our number service vouches for them.
- Those hundred are the practice numbers too, `PRACTICE_RANGE` in `@mergenpay/core`. The numbers beside them can be somebody's. So a test of where the range ends works them out from its ends, and does not write them down, log them or send them.
- `libphonenumber-js` reports the fiction range as possible but not valid. So `toE164` in `@mergenpay/core` accepts any possible number, and the app's number field (`apps/web/src/state/phone.ts`) accepts a number that is possible and either in the demo range or valid for its country. Never require `isValid()` alone.

## The circuit and its contract

How a real number is linked is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#proving-a-real-number). What to know before you touch it:

- **The circuit is frozen.** `circuits/telegram-number` is built into the contract on Stellar as a key, and nobody can change that contract. A changed circuit has another key, also when only its form was changed. It then needs a new contract, and every real number has to be linked again. So change it for a mistake, and not to tidy up.
- If it has to be: `pnpm circuit:build` writes the compiled circuit and its key, `CIRCUIT_KEY_SHA256` (`packages/telegram-proof/src/circuit.ts`) is changed by hand, `node scripts/telegram-fixtures.mjs` makes the proofs for the contract's tests again, and `pnpm chain:deploy sandbox --only telegram` and the same for `demo` make the new contracts. Commit all of it together. The same goes for a change in `contracts/telegram-attester` or another version of the checker.
- `circuits/vendor` is other people's code. It says where it is from and what was changed. Do not tidy it up. The checker in the contract is a published crate, and nothing of it is copied in.
- **The pretend Telegram** is `packages/telegram-proof/src/pretend-telegram.ts`. It signs answers of the real one's shape for the tests and for the sandbox. With `pnpm dev`, and in every build for the sandbox, the page `/pretend-telegram` opens where the public site opens Telegram's window (`apps/web/vite.pretend-telegram.ts`). The public site is built without it. Its key is public on purpose, so it proves nothing about anybody. The demo's contract for real numbers knows the key of the real Telegram only. No test logs in at the real one.
- **The practice login** is for people who want to try a number of their own on the public site without giving Telegram theirs. It is a page of ours, `/practice-login` (`apps/web/src/practice-login.ts`), and it signs with the key of the pretend Telegram. The demo has a second contract that goes by that key, `practice` in `contracts/deployments/demo.json`. So everybody can have that contract vouch for any number, and one rule keeps it harmless: **its word counts for `PRACTICE_RANGE` and for nothing else** ([why](docs/ARCHITECTURE.md#the-practice-login)). Never widen that range, and never let a setting, a record or an answer decide whether a number is in it. Do not take this contract's word for an order or a budget.
- That page sends nothing to anybody and shares no module with the app. `apps/web/vite.complete.ts` reads the finished build and stops it when the public key is in a part of the app, or when the page allows more than it should.
- Whose word counts for a number is decided in one place, `vouchingFor` in `packages/sdk/src/deployment.ts`. Do not name an attester for a real number by hand.
- The word of this contract is for payments. A contract that gives something once for each number must not take it, because one person can have several identifiers for one number.

## The three pictures

- Stellar draws a mark when a new person gets a number, and the interface shows it as three pictures. The list of 128 pictures in `packages/core/src/pictures.ts` is frozen: changing one, or its place, changes what people see for a number that is linked already. Only the name of a picture in one language may be corrected.
- Code compares the whole mark, never the pictures.
- They are the only emoji in the interface.

## Networks and releases

- The test network is the default everywhere: the app, the services of the demo, the SDK without a `networkPassphrase`, and every script outside `scripts/mainnet`. Do not add a flag that changes that.
- Two sets of contracts are on testnet, with the same code (`contracts/deployments`). `sandbox` is for `pnpm dev`, CI and contributors. It uses the published test lookup key, which hides nothing, and takes the word of the pretend Telegram, which proves nothing. `demo` is what the public site uses, with a secret lookup key and the real Telegram, and one contract more for the practice login. Deploy new ones only when the contracts change, commit the file that the script rewrites with that change, and run `pnpm chain:keepalive`: the network stores a new contract for seven days only.
- `scripts/mainnet` is the only code that can send a main-network transaction ([scripts/mainnet/README.md](scripts/mainnet/README.md)). A maintainer runs it by hand in a terminal. An agent or CI never runs it on the main network, never opens `~/.mergen`, and never signs, sends or funds anything there. Reading the main network is fine, and so is `pnpm mainnet:rehearse`, which runs the same steps on testnet: do that after every change to these scripts.
- Only made-up demo numbers are ever linked on the main network. The public history keeps every link for good, so a real person's number does not belong there.
- The demo has two secrets: the attester key (`services/attester/.dev.vars`) and the lookup key (`services/hosted/.demo.vars`). Both files are ignored by git, and the public deployment has the same values in the host's secret settings. Never print them, commit them or put them on a command line. There is no secret for real numbers.
- No `npm publish` without the maintainers' explicit decision. The packages that are meant for npm build and pack in CI.
- Testnet calls (Friendbot, Horizon, RPC) with throwaway keys are fine for building and testing.

## Design

Follow [design/BRAND.md](design/BRAND.md). In short: the product is the first screen; theme only through the CSS variables in `apps/web/src/index.css`, in both looks (paper and graphite; the switch is in every header); clay means a phone number and pine means a wallet; motion explains a change the user caused and respects `prefers-reduced-motion`; everything works by keyboard, with a screen reader and at 390 px wide. The list of cliches to avoid is in BRAND.md and is part of review.
