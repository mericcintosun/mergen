/**
 * The practice login of the public site: a page of ours, /practice-login, for people who want to
 * try a number "of their own" without giving Telegram theirs (src/practice-login.ts). It signs
 * with the key that everybody knows, and the demo has a contract that goes by it. The word of
 * that contract counts for +1 212 555 0100 to 0199 and for nothing else, in every reader
 * (`vouchingFor` in packages/sdk/src/deployment.ts).
 *
 * The page says that nothing typed there is sent to anybody. That rests on its script, which asks
 * no server for anything. Its policy below backs that up as far as a policy can: the browser stops
 * fetches, beacons and forms. It would not stop a picture of this site or another address. The
 * host's own policy, for every page, is in vercel.json, and a browser keeps to both.
 *
 * The sandbox has no such page. Its Telegram is a pretend one already (vite.pretend-telegram.ts).
 * What a finished build has to have, and must not have, is checked in vite.complete.ts.
 */
import type { Plugin } from "vite";
import { practice as words } from "./src/i18n/en/practice.ts";
import { ownPage } from "./vite.own-page.ts";

export const PRACTICE_PATH = "/practice-login";
export const PRACTICE_SCRIPT = "src/practice-login.ts";

/** What the page needs is its script, its styles, its fonts and the picture on its tab. */
export const PRACTICE_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self'",
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join("; ");

export const practiceLogin = (): Plugin =>
  ownPage({
    path: PRACTICE_PATH,
    script: PRACTICE_SCRIPT,
    title: words.title,
    head: (built) => [
      // Not in development: there Vite loads the page's modules one by one, and listens for more.
      ...(built
        ? [`<meta http-equiv="Content-Security-Policy" content="${PRACTICE_POLICY}" />`]
        : []),
      `<meta name="referrer" content="no-referrer" />`,
      `<meta name="theme-color" content="#f5f3ee" />`,
      `<link rel="icon" href="/favicon.svg" type="image/svg+xml" />`,
    ],
  });
