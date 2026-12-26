# apps/web: the site and the app

One single-page app with a small public site and the product. The site explains Mergen in plain words. In the app a person makes a wallet, gets a number, is paid by it, pays others, changes wallets and turns the number off. Everything is on Stellar's test network, with test money, in English, Spanish and Turkish.

It is built with Vite, React 19, React Router 8, Tailwind CSS 4, shadcn/ui and Motion. It talks to Stellar through [`@mergenpay/sdk`](../../packages/sdk/README.md), and makes wallets with [`@mergenpay/passkey`](../../packages/passkey/README.md).

This is the map for somebody who changes it. How it fits into the rest is in [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md#web-app), the design rules are in [design/BRAND.md](../../design/BRAND.md), and the rules that reviews check are in [AGENTS.md](../../AGENTS.md).

## Where things live

| Folder              | What is in it                                                                                                                                                                                                        |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app`           | `routes.tsx`, the table of all pages, and `router.tsx`, which runs it in the browser. The two layouts: one for the site, one for the app                                                                             |
| `src/pages`         | The site: `landing`, `how-it-works`, `privacy`, `not-found`                                                                                                                                                          |
| `src/features`      | The app's screens, one folder for each thing a person does: `onboarding`, `number`, `pay`, `activity`, `wallets`, `guide`. `shell` has the menu, the commands and the toasts, `shared` what several screens use      |
| `src/components`    | `brand`: Mergen's own pieces, such as the number card, the pictures, the keypad, hold to send and slide to turn off. `site`: what the site's pages share. `ui`: shadcn/ui, added with its CLI and not edited by hand |
| `src/state`         | What the app knows and does ([below](#how-the-state-works))                                                                                                                                                          |
| `src/i18n`          | Every word that a person can read ([below](#words))                                                                                                                                                                  |
| `src/lib`           | Settings (`config.ts`, `deployment.ts`), page heads (`seo.ts`), motion presets and small helpers                                                                                                                     |
| `src/index.css`     | The theme, in both looks, as CSS variables                                                                                                                                                                           |
| `vite.seo.ts`       | The build step that writes one HTML file for each page and language, `robots.txt` and `sitemap.xml`                                                                                                                  |
| `src/prerender.tsx` | The first screen of a page as HTML. The build calls it (`vite.prerender.ts`), so that a page can be read before any script has run                                                                                   |
| `e2e`               | The tests in a real browser (Playwright)                                                                                                                                                                             |

| Address                                  | Page                                                         |
| ---------------------------------------- | ------------------------------------------------------------ |
| `/`, `/how-it-works`, `/privacy`         | The site, in English                                         |
| `/es`, `/es/how-it-works`, `/es/privacy` | The site, in Spanish                                         |
| `/tr`, `/tr/how-it-works`, `/tr/privacy` | The site, in Turkish                                         |
| `/app`                                   | My number: set up, see what arrived, keep, move and turn off |
| `/app/pay`                               | Pay                                                          |
| `/app/activity`                          | Activity: payments that repeat, and what happened            |
| `/pretend-telegram`                      | Only in the sandbox: stands in for Telegram's window         |
| `/practice-login`                        | Only on the public site: a login for trying it, not Telegram |

## How the state works

A screen reads `state` and calls `actions`, both from `useMergen()`. It never calls the SDK.

| In `src/state` | What it does                                                                                                                                                                                                                                                                          |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `actions.ts`   | Everything a screen can ask for. An action puts an event into the state and, where something has to happen outside, starts the effect that does it                                                                                                                                    |
| `machine/`     | **Decides.** A pure reducer in four parts: `number` (set up, open, keep, move, turn off), `pay`, `wallets` and `world` (money that arrives, orders, the guide). Start reading at `types.ts`. It never waits, never fetches and never fakes progress                                   |
| `effects/`     | **Do.** One file for each flow: `number`, `pay`, `lookup`, `orders`, `incoming`, `wallets`, `guest` (the test wallets), `smart` (what only a smart wallet needs), `world` (the rates). Each reports what really happened as an event                                                  |
| `wallets/`     | **Hold keys.** `passkey.ts` is the wallet made here, an account or a [smart wallet](../../docs/ARCHITECTURE.md#a-wallet-for-passkeys-that-give-no-secret), `kit.ts` talks to the wallets in this browser, `key-vault.ts` keeps all the test wallets. Only addresses leave this folder |
| `device.ts`    | The one thing that outlives the tab: the passkey's name and a sealed note                                                                                                                                                                                                             |
| `store.tsx`    | Joins the parts, and runs what goes on by itself: looking up what is typed, watching for money, reading rates and orders                                                                                                                                                              |

To add something a person can do: an event in `machine/events.ts`, what it changes in one part of the machine, an effect if the network is needed, an action, and then the screen. The reducer and the effects are tested without a browser and without the network ([test-kit.ts](src/state/test-kit.ts) has the stand-ins).

### A number of one's own

Somebody can link their own number instead of a made-up one. How that works, and whom one has to trust, is in [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md#proving-a-real-number). It is a trial on Stellar's test network and not for real money: nobody outside has checked it, and [SECURITY.md](../../SECURITY.md#known-and-not-solved-yet) says what is known. In the app:

1. The person chooses their own number. Only now the browser fetches what the check needs, about 23 MB, once. Of these, 16.8 MB are the public points that the device works with. None of it is in the first screen's files.
2. The press on "Continue with Telegram" opens the window directly, or the browser would block it. The question holds one value that ties the answer to this wallet ([telegram.ts](src/features/onboarding/telegram.ts)).
   Some browsers open no window for the page all the same: a page blocker can put its own `window.open` in the place of the browser's, and then no setting of the browser helps. The button then becomes a link to the same address, which the browser follows by itself. The page has no window to compare the answer with in that case, so it goes by the origin the answer comes from. The value in the question still ties it to this wallet.
3. This device works on the answer, and the wallet approves the link ([effects/number.ts](src/state/effects/number.ts)). The number and the answer go into no request. A device that cannot do it is told so, and nothing of ours does it instead.

A link lasts 30 days, or 1 in a test wallet. "Keep it longer" on My number runs the second and the third step again, in the same wallet ([keep-longer.tsx](src/features/number/keep-longer.tsx)). When Telegram answers with another number, nothing is changed. A made-up number needs only the press and the wallet's approval. Once the link has ended, the same button says "Link it again", also to somebody who opens their wallet later or on another device.

The device works with Noir 1.0.0 (`@noir-lang/noir_js`, `acvm_js` and `noirc_abi`) and Barretenberg 6.1.0 (`@aztec-foundation/bb.js`), each at exactly that version. Barretenberg runs as WebAssembly only, never as its native program, and the app fetches nothing from Aztec's servers while it runs. On an Apple M4, on 23 December 2026 and while other work was running, a proof took 5 to 6 seconds in Chromium and 6 to 7 seconds in WebKit, on one thread, and the program needed about 310 MB of memory. No phone was measured. The files and the figures are in [packages/telegram-proof](../../packages/telegram-proof/README.md).

In the sandbox the window is `/pretend-telegram`, a page of our own ([vite.pretend-telegram.ts](vite.pretend-telegram.ts)). It takes the American numbers for fiction, +1 212 555 0100 to 0199, so anybody can try the whole way without an account. The public site is built without that page, and its build fails if anything of it is inside.

The public site has a page of its own for the same numbers, `/practice-login` ([src/practice-login.ts](src/practice-login.ts)). It is for people who only want to look and would rather not log in to Telegram, and it opens from "Just looking? Practise with a pretend login". It says first of all that it is not Telegram, in the person's language, and it sends nothing to anybody. Its key is public, and [one rule keeps that harmless](../../docs/ARCHITECTURE.md#the-practice-login). The page shares no module with the app, so nothing of it is in the app's files. [vite.complete.ts](vite.complete.ts) reads the finished build, and stops it when one of these things is not so.

## Words

Every word is in `src/i18n/en`, `src/i18n/es` and `src/i18n/tr`: `app.ts` for the app, `site/` for the pages, `practice.ts` for the practice login, and `src/i18n/seo` for search results and link previews. Nothing a person can read is written in a component.

- The English words decide which entries there are. A missing or a surplus one in Spanish or Turkish is a type error.
- [copy.test.ts](src/i18n/copy.test.ts) reads every language. It fails on a technical word (contract, key, signature, testnet and the rest of the list), on an exclamation mark, on a phone number outside the made-up range, and on a payment that failed without saying that nothing was sent.
- Names and amounts come in through `{{name}}`. No sentence may depend on the ending of what is filled in, because Turkish puts endings on words, or on its gender or number, because Spanish words agree with them.

To add a language: add it to [languages.ts](src/i18n/languages.ts), write its folder and its entry in `seo`, and name it in the script and the styles of [index.html](index.html). Put the script's new hash and the new addresses into [vercel.json](../../vercel.json). Add its banned words to the word test and to [e2e/kit.ts](e2e/kit.ts), and give the 128 pictures their names in [`@mergenpay/core`](../../packages/core/src/pictures.ts). The compiler and the tests name what is missing. Until a language has a film of its own, its page shows the English one ([film-files.ts](src/pages/landing/film-files.ts)).

The language switch in the headers shows the two letters of the language a page is in, and opens a list of all of them by their own names. Numbers and dates are written the way the language writes them. Spanish is written differently from country to country, so there the device's own country decides (`es-MX`, `es-CO`), and without one Latin America's way ([locale.ts](src/i18n/locale.ts)).

## Commands

From the repository root, `pnpm dev` starts this app on http://localhost:5173 together with the three services it calls. That is the normal way to run it. From this folder:

```sh
pnpm dev         # only this app; it needs the services, which the root `pnpm dev` starts
pnpm test        # unit tests (Vitest)
pnpm typecheck
pnpm build       # checks the types, then writes dist/
pnpm e2e         # the tests in a browser, on Stellar's test network
```

The dev server passes `/svc/attester`, `/svc/pepper` and `/svc/wallets` on to the local services, so the browser only calls its own origin. All settings are in [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md#the-web-app).

### The tests in a browser

`pnpm e2e` needs Chromium once: `pnpm exec playwright install chromium`. It starts the root `pnpm dev` itself when nothing is running. Every test runs three times: `desktop`, `phone` (390 by 664, the room that Safari leaves a page on an iPhone) and `reduced-motion`. They use throwaway wallets and test money.

| File                                           | What it walks through                                                                                                                                                                                                                                      |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [journey.spec.ts](e2e/journey.spec.ts)         | One person from the first press to the last: a wallet with a fingerprint, a number, a payment with a note, the number kept for longer, another wallet, off, and "Nothing was sent"                                                                         |
| [return.spec.ts](e2e/return.spec.ts)           | Closing the page and coming back, with both kinds of passkey: the wallet opens with its number, pays, repeats a payment, sees when the next one goes out, and stops it. The same on another device, and a browser without passkeys                         |
| [two-people.spec.ts](e2e/two-people.spec.ts)   | Two browsers. One person turns their number off, or moves it, while the other has a payment to it on the screen. And a payment that repeats says beforehand when it will not go out, and why                                                               |
| [own-number.spec.ts](e2e/own-number.spec.ts)   | A number of one's own: linked with the pretend Telegram, paid, kept for longer, there next time, turned off. A closed window, a browser that opens no window for the page, and a device that cannot do the check. Every request is searched for the number |
| [own-wallet.spec.ts](e2e/own-wallet.spec.ts)   | A person's own Stellar wallet: linked, paid into, kept for longer and turned off. The wallet is a stand-in for the Rabet extension, with a throwaway key                                                                                                   |
| [looks.spec.ts](e2e/looks.spec.ts)             | Addresses, both looks and every language                                                                                                                                                                                                                   |
| [presses.spec.ts](e2e/presses.spec.ts)         | Presses that come while something is still changing. None may be lost                                                                                                                                                                                      |
| [pages.spec.ts](e2e/pages.spec.ts)             | Every page opens. CI runs it against the production build                                                                                                                                                                                                  |
| [first-paint.spec.ts](e2e/first-paint.spec.ts) | What a page shows before its scripts arrive, or without them. It needs a build, and CI runs it with `pages`                                                                                                                                                |

[kit.ts](e2e/kit.ts) has what they share: a device with a fingerprint reader, and the rules of the house. On the way they check that no technical word is on a screen, that there is one primary button, and that the number and the wallet's key are in no address, title, console line or storage.

```sh
E2E_BASE_URL=https://<site> pnpm e2e                             # against a deployment
E2E_BASE_URL=https://<site> pnpm e2e own-number                  # only: the real Telegram's window, and the practice login
E2E_TARGET=build pnpm exec playwright test pages                 # against the production build, after `pnpm build`
```
