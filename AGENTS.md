# Rules for contributors and coding agents

Read [README.md](README.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) first. The rules below are not style preferences: tests and reviews check them, and breaking one is a bug.

## Commands

Run everything from the repository root with pnpm 10 and Node 24.

```sh
pnpm install                       # install every workspace
pnpm dev                           # first run sets this machine up on Stellar testnet (scripts/chain-setup.mjs),
                                   # then: web app on 5173, Workers on 8791 (bridge), 8792 (attester), 8793 (pepper)
pnpm chain:proof                   # with `pnpm dev` running: the unlink proof on Stellar testnet, with explorer links
pnpm chain:verify                  # builds both contracts and compares their SHA-256 with the code on testnet; reads only
                                   # (needs Rust 1.96.0, wasm32v1-none and the Stellar CLI; without them: the last local build)
pnpm chain:keepalive               # extends how long testnet stores the two contracts; needs no key of this project
pnpm contracts:build               # optional: build the contracts without comparing them
pnpm chain:deploy                  # optional: deploy contracts of your own to testnet (needs Rust and the Stellar CLI)
pnpm mainnet:rehearse --yes        # the main-network launch, rehearsed on testnet; never run `pnpm mainnet` as an agent
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm exec prettier --check .
pnpm --filter @mergen/web e2e      # Playwright on real testnet: the trail, and presses that must not be lost (desktop, phone, reduced motion)
pnpm --filter <workspace> <script> # run one workspace, e.g. pnpm --filter @mergen/web test
cd contracts && cargo test         # Soroban contract tests
```

- Port 8787 is not used by this project. Keep the ports above.
- Add a dependency only to the workspace that needs it, with `pnpm --filter <workspace> add <pkg>`, on its latest stable version (no beta, rc or canary).
- Add shadcn/ui components with the CLI: `pnpm dlx shadcn@4.24.1 add <component> -c apps/web`. Compose and theme them; do not fork them.

## Language

Everything in this repository is English: UI copy, code, comments, tests and docs. There is one language and no language switch. The app's copy lives in `apps/web/src/i18n/locales/en.ts` and the copy of the site pages in `apps/web/src/content/`. The word test (`apps/web/src/i18n/copy.test.ts`) reads both, so the word rules are tested in one place. The product name is Mergen.

## The frontend is simple

Rule one: an ordinary person must understand every screen in five seconds and never meet a technical word, an address, a code or a hash. Technical depth belongs in [README.md](README.md) and `docs/`, never in the UI. This holds for the site pages and for the app.

- Never show in the UI: code, commands, JSON or QR codes; wallet addresses or their endings; transaction hashes or ledger numbers; identicons; the `+number*domain` copy line; a technical activity log; step names that describe internals. The Activity tab is not such a log: it is a plain list of what happened, in everyday words, and each row opens its page with "View on Stellar".
- Never use these words in UI text: blockchain, on-chain, ledger, hash, transaction ID, contract, Soroban, SEP, federation, protocol, identifier, blind or blinded, BLS, key, keypair, secret, signature, attester or attested, pepper, bridge, record store, stand-in, Horizon, Friendbot, testnet, lookup service, USDC, API, SDK, CLI, or "verified" on its own. They are fine in code, package names and docs.
- Use everyday words instead: phone number, wallet, Stellar wallet, link, unlink (turn off), pay, send, receive, demo, test money, dollars ("$"), XLM, "View on Stellar".
- The word test and the end-to-end test both carry the word list. Change them together with this file.
- Sentence case everywhere. No uppercase, letter-spaced labels. Sentences of at most about 14 words.
- One primary button per screen: exactly one filled shadcn `Button` (the default variant) in the page content or in the open dialog. Everything else is secondary, outline, ghost or link. The site header's "Try the demo" button steps back to an outline while a page's own primary button is on screen.
- Every result says what happened, says "Nothing was sent" where that is true, and says what to do next. A toast is never the only copy of a result.
- Do not claim a time ("in under a minute") that has not been measured.

## The phone number stays in memory

- Never put a phone number in a URL of the site or the app, a page title, `localStorage`, `sessionStorage`, IndexedDB or a cookie. The app's title is always "Mergen"; the site pages have fixed titles.
- No route carries a number. The app has three routes, `/app` (My number), `/app/pay` (Pay) and `/app/activity` (Activity). On first load the route decides which tab is open, so a link to `/app/pay` and a reload on it both show Pay. After that the tab and the route follow each other.
- Never log a phone number, an identifier or a request URL, in the browser or in a Worker. Worker observability stays off.
- In-app lookups send the number only in a POST body (server path) or not at all (blind path).
- The SEP-0002 lookup (`GET /address?q=…`) is the one place a number arrives in a query string, because the standard defines it so. Only outside wallets use it. For the check that runs after an unlink, the app asks the same question with `POST /address` and a JSON body, so the app never puts a number in a URL. The UI never shows that address.

## Secret keys stay in memory

- Keys made in the browser live in the module-level vault (`apps/web/src/state/key-vault.ts`). They never enter React state, are never logged, serialised or stored, and disappear when the tab closes.
- Scripts that need a testnet key make a random one and discard the secret when they are done. Never commit a secret key or a `.dev.vars` file.

## Honesty

- The app and the docs claim only what the running code does.
- The screens carry no demo badge. The ⋯ menu in the app header has "About this demo", which opens a plain dialog saying that this is a demo with test money and made-up demo numbers, and where the number link is kept. The site says the same in its own words: the note under the hero button, the footer line, the questions on "How it works" and the Privacy page.
- Where the link is kept depends on the build, so that copy has two wordings and `apps/web/src/lib/link-store.ts` picks one: "saved on the Stellar test network" when the directory contract is configured (the default after `pnpm dev`), and "kept by the demo service on this computer, not saved on Stellar" when the local stand-in store is in use. Add both wordings whenever a new sentence describes the link, and keep both true.
- That dialog is the only label of its kind. No "Simulated" chip or tooltip on individual elements.
- Things that are not built yet are labelled "Coming later", in plain words.
- No claim of mainnet or real money, and none of security or privacy that the demo does not deliver. Linking or paying with a person's own wallet works on the test network only, and the copy beside that choice says so. The interface never calls the project open source (the word test checks it); the docs say what is true: the code is public under the MIT licence ([LICENSE](LICENSE)).
- "On Stellar" is said about the number link only in the wording for builds that keep it in the directory contract (see above), and it is always the test network.
- The full list of what is real, simulated and planned is in [README.md](README.md#what-is-real-simulated-and-planned). Every stub also says so in a code comment.
- Never fake a delay, a step, a count or a result. The figures on the site pages are drawings of the product, not results: they make no network calls, they use demo numbers, and the interactive one on the landing page is labelled "Illustration".

## Demo numbers

- Use only fictional numbers from +44 7700 900 000 to +44 7700 900 999. The sample payee is +44 7700 900 100.
- No real person's phone number anywhere: not in code, tests, fixtures, screenshots or docs.
- `libphonenumber-js` reports the fiction range as possible but not valid. So `toE164` in `@mergen/core` accepts any possible number, and the app's number field (`apps/web/src/state/phone.ts`) accepts a number that is possible and either in the demo range or valid for its country. Never require `isValid()` alone.

## Networks and releases

- The test network is the default everywhere: the app, the services of the demo, the SDK without a `networkPassphrase`, and every script outside `scripts/mainnet`. Do not add a flag that changes that.
- `scripts/mainnet` is the only code that can send a main-network transaction ([scripts/mainnet/README.md](scripts/mainnet/README.md)). A maintainer runs it by hand in a terminal. An agent or CI never runs it on the main network, never opens `~/.mergen`, and never signs, sends or funds anything there. Reading the main network is fine, and so is `pnpm mainnet:rehearse`, which runs the same steps on testnet: do that after every change to these scripts.
- Only made-up demo numbers are ever linked on the main network. The public history keeps every link for good, so a real person's number does not belong there.
- The directory and pay contracts are on Stellar testnet; their addresses are in `contracts/testnet.json`. `pnpm chain:deploy` deploys new ones to testnet with throwaway keys and rewrites that file: do it only when the contracts change, and commit the new file with the change.
- The attester key of the demo is the only secret of the test network. It lives in `services/attester/.dev.vars` on a developer's machine (written by `pnpm chain:setup` or `pnpm chain:deploy`) and in the host's secret settings for a public deployment. Never print it, commit it or put it on a command line.
- No `npm publish` without the maintainers' explicit decision.
- Testnet calls (Friendbot, Horizon, RPC) with throwaway keys are fine for building and testing.

## Design

Follow [design/BRAND.md](design/BRAND.md). In short: the product is the first screen; theme only through the CSS variables in `apps/web/src/index.css`, in both looks (paper and graphite; the switch is in every header); clay means a phone number and pine means a wallet; motion explains a change the user caused and respects `prefers-reduced-motion`; everything works by keyboard, with a screen reader and at 390 px wide. The list of cliches to avoid is in BRAND.md and is part of review.
