/**
 * A pretend Telegram for the sandbox. The contract of the sandbox does not go by Telegram's key,
 * but by one that everybody knows, so that anybody with a copy of this repository can link a
 * number of "their own" without an account and without a bot. This page signs with that key. It
 * opens where the public site opens Telegram's window (src/lib/deployment.ts).
 *
 * The public site is built without it, and vite.complete.ts looks once more. What the page signs
 * would be worth nothing there: that contract holds the key of the real Telegram.
 */
import type { Plugin } from "vite";

const SCRIPT = "src/pretend-telegram.ts";
const FILE = "pretend-telegram.html";
export const PRETEND_TELEGRAM_PATH = "/pretend-telegram";

const pageWith = (script: string) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="robots" content="noindex" />
    <title>Pretend Telegram</title>
    <script type="module" src="${script}"></script>
  </head>
  <body></body>
</html>
`;

export function pretendTelegram(): Plugin {
  let isBuild = false;
  let script = "";
  return {
    name: "mergen:pretend-telegram",
    // The pages of the site are drawn by a build of their own (vite.prerender.ts).
    apply: (_config, env) => !env.isSsrBuild,
    configResolved(config) {
      isBuild = config.command === "build";
    },
    configureServer(server) {
      server.middlewares.use(PRETEND_TELEGRAM_PATH, (_req, res) => {
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.end(pageWith(`/${SCRIPT}`));
      });
    },
    buildStart() {
      if (isBuild) script = this.emitFile({ type: "chunk", id: SCRIPT, name: "pretend-telegram" });
    },
    generateBundle() {
      const source = pageWith(`/${this.getFileName(script)}`);
      this.emitFile({ type: "asset", fileName: FILE, source });
    },
  };
}
