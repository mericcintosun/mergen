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
import { ViewTransition, type ComponentType } from "react";
import {
  Outlet,
  ScrollRestoration,
  createBrowserRouter,
  useMatches,
  type RouteObject,
} from "react-router";
import { RouteError } from "@/components/site/route-error";
import SiteLayout from "@/layouts/site-layout";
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

/**
 * The root: scroll restoration (top on a new page, the old position on back)
 * and the cross-layout transition. Moving between the site and the app
 * crossfades the whole page; moves inside the site animate only the content
 * (see SiteLayout). The CSS for both lives in components/site/site.css.
 */
function Root() {
  const layout = useMatches()[1]?.id ?? "site";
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
