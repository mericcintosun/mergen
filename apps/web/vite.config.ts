import { readFileSync } from "node:fs";
import path from "node:path";
import { telegramProof } from "@mergenpay/telegram-proof/vite";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type ProxyOptions } from "vite";
import { configDefaults } from "vitest/config";
import { resolveSiteUrl } from "./src/lib/seo.ts";
import { completeBuild } from "./vite.complete.ts";
import { practiceLogin } from "./vite.practice-login.ts";
import { pretendTelegram } from "./vite.pretend-telegram.ts";
import { seoPages } from "./vite.seo.ts";

/**
 * Same-origin proxy for the local Workers: the browser only calls /svc/*.
 * /svc/wallets -> 8791, /svc/attester -> 8792, /svc/pepper -> 8793 (prefix stripped).
 * Port 8787 is never used.
 */
function service(prefix: string, port: number): ProxyOptions {
  return {
    target: `http://localhost:${port}`,
    changeOrigin: true,
    rewrite: (p) => p.slice(prefix.length) || "/",
    configure(proxy) {
      // Some request paths (the wallet address lookup) contain a phone number.
      // Vite's default proxy error handler logs the full request URL, so this
      // handler answers 502 without logging, and later "error" listeners
      // (Vite's own) are not attached.
      proxy.on("error", (_err, _req, res) => {
        if ("writeHead" in res) {
          if (!res.headersSent && !res.writableEnded) {
            res.writeHead(502, { "Content-Type": "text/plain", "Cache-Control": "no-store" }).end();
          }
        } else {
          res.end();
        }
      });
      const on = proxy.on.bind(proxy);
      proxy.on = ((event: string, listener: (...args: unknown[]) => void) =>
        event === "error" ? proxy : on(event as "error", listener)) as typeof proxy.on;
    },
  };
}

/**
 * The headers every page gets on the host, from vercel.json. `vite preview` sends the same
 * ones, so a script or a request that the content security policy would stop is stopped in
 * the local production build and in CI too, not only after a deployment.
 */
function hostHeaders(): Record<string, string> {
  const file = path.resolve(import.meta.dirname, "../../vercel.json");
  const { headers } = JSON.parse(readFileSync(file, "utf8")) as {
    headers: { source: string; headers: { key: string; value: string }[] }[];
  };
  const everyPage = headers.find((rule) => rule.source === "/(.*)")?.headers ?? [];
  return Object.fromEntries(everyPage.map(({ key, value }) => [key, value]));
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, import.meta.dirname, "VITE_");
  // The one place the site's public address comes from: VITE_SITE_URL, or the default in
  // src/lib/seo.ts. Canonical links, the sitemap and link previews are built from it.
  const siteUrl = resolveSiteUrl(env.VITE_SITE_URL);
  // Which contracts it is built for (src/lib/deployment.ts).
  const isPublic = env.VITE_MERGEN_DEPLOYMENT === "demo";

  return {
    plugins: [
      react(),
      tailwindcss(),
      // Makes the large files that a device needs to check Telegram's answer, before anything
      // looks for them.
      telegramProof(),
      // The page to log in at without a Telegram account: one for each kind of build.
      isPublic ? practiceLogin() : pretendTelegram(),
      seoPages(siteUrl),
      completeBuild({ isPublic }),
    ],
    // The app reads the same address the build used, whether or not the variable was set.
    define: { "import.meta.env.VITE_SITE_URL": JSON.stringify(siteUrl) },
    // e2e/ holds the Playwright trail; it runs with `pnpm --filter @mergenpay/web e2e`.
    test: { exclude: [...configDefaults.exclude, "e2e/**"] },
    resolve: {
      alias: {
        "@": path.resolve(import.meta.dirname, "./src"),
      },
    },
    server: {
      port: 5173,
      proxy: {
        "/svc/wallets": service("/svc/wallets", 8791),
        "/svc/attester": service("/svc/attester", 8792),
        "/svc/pepper": service("/svc/pepper", 8793),
      },
    },
    preview: {
      headers: hostHeaders(),
      proxy: {
        "/svc/wallets": service("/svc/wallets", 8791),
        "/svc/attester": service("/svc/attester", 8792),
        "/svc/pepper": service("/svc/pepper", 8793),
      },
    },
  };
});
