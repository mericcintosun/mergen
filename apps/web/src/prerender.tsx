/**
 * The first screen of a page as HTML, for the build (vite.prerender.ts). It runs in Node, never in
 * a browser, and draws the same routes with the same words as the site.
 *
 * Why: the text of a page is then in the file the server sends. It can be read before any script
 * has run, on a slow phone, and by a reader that runs none (link previews, search engines,
 * assistants). The browser draws the page again when its scripts are there (main.tsx), so nothing
 * here has to survive: no state, no effects, only what the first moment looks like.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { StaticRouterProvider, createStaticHandler, createStaticRouter } from "react-router";
import { Providers } from "@/app/providers";
import { routes } from "@/app/routes";
import { showLanguage } from "@/i18n";
import type { Language } from "@/i18n/languages";
import { writeSaved } from "@/state/device";

const handler = createStaticHandler(routes);

export interface Visitor {
  /** This person made a wallet here before, so the app greets them with another first screen. */
  savedWallet?: boolean;
}

/** Gives the app a device of its own to read from: empty, or with a wallet on it. */
function pretend({ savedWallet = false }: Visitor): void {
  const kept = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (name: string) => kept.get(name) ?? null,
      setItem: (name: string, value: string) => void kept.set(name, value),
    },
  });
  if (savedWallet) writeSaved("a passkey", null);
}

/** The page at `path` in `language`. Throws when no page can be drawn, so that a build fails. */
export async function prerender(
  path: string,
  language: Language,
  visitor: Visitor = {},
): Promise<string> {
  pretend(visitor);
  await showLanguage(language);
  const context = await handler.query(new Request(new URL(path, "http://localhost")));
  if (context instanceof Response) throw new Error(`${path} answers with a redirect.`);
  const [problem] = Object.values(context.errors ?? {});
  if (problem) throw new Error(`${path} could not be drawn.`, { cause: problem });
  const router = createStaticRouter(handler.dataRoutes, context);
  return renderToStaticMarkup(
    <Providers motion={() => new Promise(() => undefined)}>
      <StaticRouterProvider router={router} context={context} hydrate={false} />
    </Providers>,
  );
}
