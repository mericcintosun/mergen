/**
 * The route table. Every page is lazy-loaded, so the landing chunk carries
 * neither the Stellar SDK nor the app state: those arrive with /app.
 *
 *   /              landing         (site layout)
 *   /how-it-works  steps and FAQ   (site layout)
 *   /privacy       plain privacy   (site layout)
 *   /app           My number       (app layout)
 *   /app/pay       Pay             (app layout)
 *   /app/activity  Activity        (app layout)
 *   *              not found       (site layout)
 *
 * No route carries a phone number, in a path, a param or a search string.
 */
import { useEffect, ViewTransition, type ComponentType } from "react";
import {
  Outlet,
  ScrollRestoration,
  createBrowserRouter,
  useLocation,
  useMatches,
  type RouteObject,
} from "react-router";
import { RouteError } from "@/components/site/route-error";
import SiteLayout from "@/layouts/site-layout";
import { applyHead, headTags, pageFor, resolveSiteUrl } from "@/lib/seo";
import "@/components/site/site.css";

/** Turns a module with a default export into a lazy route definition. */
function page(load: () => Promise<{ default: ComponentType }>) {
  return async () => ({ Component: (await load()).default });
}

/** Where the router keeps this tab's scroll positions. They are numbers, nothing else. */
const SCROLL_STORE = "mergen-scroll";

/**
 * A fresh visit starts at the top. The router files the first page of every
 * visit under the same key, so a page opened from the address bar would
 * otherwise start at the scroll position of the page before it. A reload and
 * back or forward keep their place.
 */
function forgetFirstPageScroll() {
  try {
    const [visit] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
    if (visit?.type !== "navigate") return;
    const saved = sessionStorage.getItem(SCROLL_STORE);
    if (!saved) return;
    const positions = JSON.parse(saved) as Record<string, number>;
    delete positions.default;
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
function useHeadSync() {
  const { pathname } = useLocation();
  useEffect(() => {
    // An error screen names itself in the title. Leave that alone.
    if (router.state.errors) return;
    applyHead(document, headTags(pageFor(pathname), SITE_URL));
  }, [pathname]);
}

/**
 * The root: scroll restoration (top on a new page, the old position on back)
 * and the cross-layout transition. Moving between the site and the app
 * crossfades the whole page; moves inside the site animate only the content
 * (see SiteLayout). The CSS for both lives in components/site/site.css.
 */
function Root() {
  const layout = useMatches()[1]?.id ?? "site";
  useHeadSync();
  return (
    <>
      <ScrollRestoration storageKey={SCROLL_STORE} />
      <ViewTransition key={layout} enter="page-enter" exit="page-exit" default="none">
        <Outlet />
      </ViewTransition>
    </>
  );
}

const routes: RouteObject[] = [
  {
    id: "root",
    Component: Root,
    // Nothing to show while the first page's chunk loads; it is small.
    HydrateFallback: () => null,
    ErrorBoundary: () => <RouteError scope="root" />,
    children: [
      {
        id: "site",
        Component: SiteLayout,
        children: [
          {
            // Errors inside a site page keep the header and footer.
            ErrorBoundary: () => <RouteError scope="site" />,
            children: [
              { index: true, lazy: page(() => import("@/routes/landing/page")) },
              { path: "how-it-works", lazy: page(() => import("@/routes/how-it-works/page")) },
              { path: "privacy", lazy: page(() => import("@/routes/privacy/page")) },
              { path: "*", lazy: page(() => import("@/routes/not-found/page")) },
            ],
          },
        ],
      },
      {
        id: "app",
        path: "app",
        lazy: page(() => import("@/layouts/app-layout")),
        children: [
          {
            // Errors inside an app tab keep the app layout.
            ErrorBoundary: () => <RouteError scope="app" />,
            children: [
              { index: true, lazy: page(() => import("@/routes/app/my-number")) },
              { path: "pay", lazy: page(() => import("@/routes/app/pay")) },
              { path: "activity", lazy: page(() => import("@/routes/app/activity")) },
            ],
          },
        ],
      },
    ],
  },
];

forgetFirstPageScroll();

export const router = createBrowserRouter(routes);
