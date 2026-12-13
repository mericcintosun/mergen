# apps/web: the site and the app

One single-page app that holds a small public site and the product. The site explains Mergen in plain words. The app lets a visitor link a demo number to a wallet, get paid by number, pay a number, and unlink, all on Stellar testnet with test money.

It is built with Vite, React 19, React Router, Tailwind CSS 4, shadcn/ui and Motion. It talks to Stellar through [`@mergen/sdk`](../../packages/sdk/README.md) and keeps everything a visitor does in memory.

## Routes

| Path            | Page                                                                                          |
| --------------- | --------------------------------------------------------------------------------------------- |
| `/`             | The landing page                                                                              |
| `/how-it-works` | The steps, drawn, and questions answered in plain words                                       |
| `/privacy`      | What Mergen keeps and what it never keeps                                                     |
| `/app`          | "My number": get a demo number, see money arrive, slide to unlink                             |
| `/app/pay`      | "Pay": pick a country, type a number, set an amount and a note, choose a wallet, hold to send |
| `/app/activity` | "Activity": what happened in this visit, each row with "View on Stellar"                      |

Any other path shows the not-found page. Every route is loaded on demand ([src/router.tsx](src/router.tsx)), so the three site pages carry neither the Stellar SDK nor the app's state.

## Where things live

| Folder                                  | What is in it                                                                                                                        |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `src/state`                             | The app's logic. `machine.ts` is a pure reducer; `effects.ts` does the network work (link, lookup, pay, unlink, watch for payments). |
| `src/screens`                           | The three app tabs (`mine`, `pay`, `activity`), the payment tray and the app shell.                                                  |
| `src/components/mergen`                 | The product's own components: number card, keypad, country picker, hold to send, slide to unlink, the arc.                           |
| `src/components/ui`                     | The shadcn/ui base components, added with the shadcn CLI and themed through CSS variables.                                           |
| `src/components/site`, `src/routes`     | The site's layout kit and the page of each route.                                                                                    |
| `src/content`, `src/i18n/locales/en.ts` | Every word on screen: the site pages' copy and the app's copy.                                                                       |
| `src/lib/config.ts`                     | Settings, read from `VITE_*` variables with defaults that work for `pnpm dev`.                                                       |
| `src/index.css`                         | The theme: both looks (paper and graphite) as CSS variables.                                                                         |
| `e2e`                                   | The end-to-end trail (Playwright).                                                                                                   |

The design rules are in [design/BRAND.md](../../design/BRAND.md), and the structure is described in [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md#web-app).

## Commands

From the repository root, `pnpm dev` starts this app on http://localhost:5173 together with the three services it calls. That is the normal way to run it.

From this folder:

```sh
pnpm dev         # Vite only. The app also needs the three services, which the root `pnpm dev` starts.
pnpm test        # 283 unit tests (Vitest)
pnpm typecheck
pnpm build       # type-checks, then writes dist/
pnpm e2e         # the end-to-end trail on Stellar testnet (Playwright)
```

`pnpm e2e` needs Chromium once: `pnpm exec playwright install chromium`. It starts the root `pnpm dev` itself when nothing is listening on port 5173. With `E2E_BASE_URL=https://<site>` it walks the same trail against a deployment and starts nothing locally. It has three projects, run one after another: `desktop` (1440 by 900), `phone` (390 by 844) and `reduced-motion`. Each runs the same four tests, and the longest one walks the whole trail with throwaway keys and test money: get a number, pay it with a note, see the money arrive, unlink, pay again and read "No one has linked this number. Nothing was sent.", then check Activity.

The dev server proxies `/svc/attester`, `/svc/pepper` and `/svc/wallets` to the local services ([vite.config.ts](vite.config.ts)), so the browser only calls paths on its own origin.

## Two rules a contributor must keep

**No protocol words in the interface.** A visitor never meets a technical word, an address or a transaction ID. [src/i18n/copy.test.ts](src/i18n/copy.test.ts) reads every string in `src/content` and in `src/i18n/locales/en.ts` and fails on a word from the list (contract, key, signature, testnet and the rest). The end-to-end trail checks the same list against the text that is on screen. Put new copy in those two places, nowhere else, and keep technical depth in the repository's documents.

**The phone number stays in memory.** It never goes into a URL, a page title, `localStorage`, `sessionStorage`, IndexedDB, a cookie or the console, and no route carries one. Keys made in the browser live in `src/state/key-vault.ts`, outside React state, and are gone when the tab closes. The end-to-end trail checks each of these places as it goes.

The full list of rules is in [AGENTS.md](../../AGENTS.md).
