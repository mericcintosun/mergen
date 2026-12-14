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

Any other path shows the not-found page, and on the host it answers with status 404. Every route is loaded on demand ([src/router.tsx](src/router.tsx)), so the three site pages carry neither the Stellar SDK nor the app's state.

The build writes one HTML file per page (`index.html`, `how-it-works.html`, `app/pay.html` and the rest, plus `404.html`). They differ only in `<head>`: each has its page's title, description, canonical link, robots rule and link preview tags, and preloads the scripts that page needs. The three site pages may be listed by search engines; the app's pages and the not-found page say `noindex`. The build also writes `robots.txt` and `sitemap.xml`. All of it comes from one table in [src/lib/seo.ts](src/lib/seo.ts), through the plugin in [vite.seo.ts](vite.seo.ts).

## Where things live

| Folder                                  | What is in it                                                                                                                                                                                     |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/state`                             | The app's logic. `machine.ts` is a pure reducer. `effects/` does the network work, one file per flow: the demo wallets, lookups, the person's own wallet, linking, paying and money that arrives. |
| `src/screens`                           | The three app tabs (`mine`, `pay`, `activity`), the payment tray and the app shell.                                                                                                               |
| `src/components/mergen`                 | The product's own components: number card, keypad, country picker, hold to send, slide to unlink, the arc.                                                                                        |
| `src/components/ui`                     | The shadcn/ui base components, added with the shadcn CLI and themed through CSS variables.                                                                                                        |
| `src/components/site`, `src/routes`     | The site's layout kit and the page of each route.                                                                                                                                                 |
| `src/content`, `src/i18n/locales/en.ts` | Every word on screen: the site pages' copy and the app's copy.                                                                                                                                    |
| `src/lib/config.ts`                     | Settings, read from `VITE_*` variables with defaults that work for `pnpm dev`.                                                                                                                    |
| `src/lib/seo.ts`, `src/content/seo.ts`  | The table of pages and what each says in search results and link previews. `VITE_SITE_URL` sets the site's public address at build time.                                                          |
| `vite.seo.ts`                           | The build step that writes one HTML file per page, `robots.txt` and `sitemap.xml` from that table.                                                                                                |
| `src/index.css`                         | The theme: both looks (paper and graphite) as CSS variables.                                                                                                                                      |
| `e2e`                                   | The end-to-end trail (Playwright).                                                                                                                                                                |

The design rules are in [design/BRAND.md](../../design/BRAND.md), and the structure is described in [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md#web-app).

## Commands

From the repository root, `pnpm dev` starts this app on http://localhost:5173 together with the three services it calls. That is the normal way to run it.

From this folder:

```sh
pnpm dev         # Vite only. The app also needs the three services, which the root `pnpm dev` starts.
pnpm test        # 351 unit tests (Vitest)
pnpm typecheck
pnpm build       # type-checks, then writes dist/
pnpm e2e         # the end-to-end trail on Stellar testnet (Playwright)
```

`pnpm e2e` needs Chromium once: `pnpm exec playwright install chromium`. It starts the root `pnpm dev` itself when nothing is listening on port 5173. With `E2E_BASE_URL=https://<site>` it walks the same trail against a deployment and starts nothing locally. It has three projects, run one after another: `desktop` (1440 by 900), `phone` (390 by 844) and `reduced-motion`. There are four files. [e2e/trail.spec.ts](e2e/trail.spec.ts) walks the whole trail with throwaway keys and test money: get a number, pay it with a note, see the money arrive, unlink, pay again and read "Nothing was sent", then check Activity. A second test in that file gives each of two people a browser of their own: one has the confirm step open while the other unlinks, and the payment must stop. [e2e/own-wallet.spec.ts](e2e/own-wallet.spec.ts) links a number to a person's own wallet, gets paid in it and unlinks with it; the wallet is a stand-in for the Rabet extension, backed by a throwaway key. [e2e/presses.spec.ts](e2e/presses.spec.ts) needs no test money: it presses with raw input while something is still changing (the look, the page, a menu or a dialog on its way out) and checks that no press is lost. [e2e/pages.spec.ts](e2e/pages.spec.ts) opens every page; CI runs it against the production build (`E2E_TARGET=build pnpm exec playwright test pages`, after `pnpm build`).

The dev server proxies `/svc/attester`, `/svc/pepper` and `/svc/wallets` to the local services ([vite.config.ts](vite.config.ts)), so the browser only calls paths on its own origin.

## Two rules a contributor must keep

**No protocol words in the interface.** A visitor never meets a technical word, an address or a transaction ID. [src/i18n/copy.test.ts](src/i18n/copy.test.ts) reads every string in `src/content` and in `src/i18n/locales/en.ts` and fails on a word from the list (contract, key, signature, testnet and the rest). The end-to-end trail checks the same list against the text that is on screen. Put new copy in those two places, nowhere else, and keep technical depth in the repository's documents.

**The phone number stays in memory.** It never goes into a URL, a page title, `localStorage`, `sessionStorage`, IndexedDB, a cookie or the console, and no route carries one. Keys made in the browser live in `src/state/key-vault.ts`, outside React state, and are gone when the tab closes. The end-to-end trail checks each of these places as it goes.

The full list of rules is in [AGENTS.md](../../AGENTS.md).
