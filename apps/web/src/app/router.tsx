/**
 * The router in the browser: the route table (./routes.tsx), the scroll position of every page,
 * and a <head> that follows the visitor.
 */
import { createBrowserRouter } from "react-router";
import { i18n } from "@/i18n";
import type { Language } from "@/i18n/languages";
import { applyHead, headTags, pageFor, resolveSiteUrl } from "@/lib/seo";
import { SCROLL_STORE, routes } from "./routes";

export const router = createBrowserRouter(routes);

/**
 * The first page of a visit stays where it is. It was there to read before the app started, and
 * whoever has scrolled on must not be sent back up. The router files the first page of every
 * visit under the same key, so without this it would go to the top, or to the place of the page
 * that somebody opened from the address bar before. A reload and back or forward keep the place
 * that the router remembers. Call it just before the app is drawn.
 */
export function keepFirstPagePlace(): void {
  try {
    const [visit] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
    if (visit?.type !== "navigate") return;
    const positions = JSON.parse(sessionStorage.getItem(SCROLL_STORE) ?? "{}") as Record<
      string,
      number
    >;
    positions.default = window.scrollY;
    sessionStorage.setItem(SCROLL_STORE, JSON.stringify(positions));
  } catch {
    // Storage can be blocked. The router then keeps no positions at all.
  }
}

/** The site's public address, as the build resolved it (see vite.config.ts). */
const SITE_URL = resolveSiteUrl(import.meta.env.VITE_SITE_URL);

/**
 * Keeps <head> in step with the page while a visitor moves around: the title, the
 * description, the canonical link, the robots rule and the preview tags, all from
 * src/lib/seo.ts. A fresh visit already has them in the HTML the server sent (see
 * vite.seo.ts); this covers the moves that load no new HTML.
 */
function syncHead(): void {
  const { errors, initialized, location } = router.state;
  // An error screen names itself in the title. Leave that alone.
  if (errors || !initialized) return;
  applyHead(document, headTags(pageFor(location.pathname), SITE_URL, i18n.language as Language));
}
router.subscribe(syncHead);
i18n.on("languageChanged", syncHead);

/** Resolves when the code of the first page is there: from then on it can be drawn in one go. */
export const firstPageReady: Promise<void> = new Promise((resolve) => {
  if (router.state.initialized) return resolve();
  const stop = router.subscribe(({ initialized }) => {
    if (!initialized) return;
    stop();
    resolve();
  });
});
