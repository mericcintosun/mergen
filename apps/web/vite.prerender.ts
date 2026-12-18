/**
 * Draws the pages at build time. src/prerender.tsx is built for Node, next to the site and with
 * the same settings, and then asked for every page in every language; vite.seo.ts puts the
 * answers into the HTML files. No browser takes part, so this runs wherever the site is built.
 */
import { mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";
import type { Language } from "./src/i18n/languages.ts";

/** What src/prerender.tsx does, as the config's own type check can read it. */
export type Draw = (
  path: string,
  language: Language,
  visitor?: { savedWallet?: boolean },
) => Promise<string>;

/** Builds the drawing code and calls `use` with it. The files it needs are gone afterwards. */
export async function withPrerender(
  root: string,
  mode: string,
  use: (draw: Draw) => Promise<void>,
): Promise<void> {
  // Inside node_modules, where Node finds the packages that the code imports.
  const outDir = mkdtempSync(path.join(root, "node_modules", ".prerender-"));
  try {
    await build({
      root,
      mode,
      logLevel: "warn",
      build: {
        ssr: "src/prerender.tsx",
        outDir,
        emptyOutDir: true,
        copyPublicDir: false,
        minify: false,
        reportCompressedSize: false,
      },
    });
    const file = pathToFileURL(path.join(outDir, "prerender.js")).href;
    await use(((await import(file)) as { prerender: Draw }).prerender);
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
}
