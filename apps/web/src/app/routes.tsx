/**
 * The route table. Every page is lazy-loaded, so the landing chunk carries
 * neither the Stellar SDK nor the app state: those arrive with /app.
 *
 *   /              landing         (site layout)
 *   /how-it-works  steps and FAQ   (site layout)
 *   /privacy       plain privacy   (site layout)
 *   /es/..., /tr/...  the same three in Spanish and in Turkish (src/i18n/languages.ts)
 *   /app           My number       (app layout)
 *   /app/pay       Pay             (app layout)
 *   /app/activity  Activity        (app layout)
 *   *              not found       (site layout)
 *
 * No route carries a phone number, in a path, a param or a search string.
 *
 * An address is matched as it is written, capital letters included (`caseSensitive`): /Privacy
 * and /ES are nobody's page. The host answers 404 for them, and so the router draws not found.
 *
 * Two readers use it: the browser (./router.tsx) and the build, which writes the first screen of
 * every page into its HTML (src/prerender.tsx). So nothing here touches the browser.
 */
import { ViewTransition, type ComponentType } from "react";
import { Outlet, ScrollRestoration, useMatches, type RouteObject } from "react-router";
import { RouteError } from "@/components/site/route-error";
import { DEFAULT_LANGUAGE, LANGUAGES } from "@/i18n/languages";
import SiteLayout from "./site-layout";
import "@/components/site/site.css";

/** Turns a module with a default export into a lazy route definition. */
function page(load: () => Promise<{ default: ComponentType }>) {
  return async () => ({ Component: (await load()).default });
}

/** Where the router keeps this tab's scroll positions. They are numbers, nothing else. */
export const SCROLL_STORE = "mergen-scroll";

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

/** The pages of the site, once per language. */
const sitePages = (): RouteObject[] => [
  { index: true, lazy: page(() => import("@/pages/landing/page")) },
  {
    path: "how-it-works",
    caseSensitive: true,
    lazy: page(() => import("@/pages/how-it-works/page")),
  },
  { path: "privacy", caseSensitive: true, lazy: page(() => import("@/pages/privacy/page")) },
  { path: "*", lazy: page(() => import("@/pages/not-found/page")) },
];

export const routes: RouteObject[] = [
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
              ...sitePages(),
              ...LANGUAGES.filter((language) => language !== DEFAULT_LANGUAGE).map((language) => ({
                path: language,
                caseSensitive: true,
                children: sitePages(),
              })),
            ],
          },
        ],
      },
      {
        id: "app",
        path: "app",
        caseSensitive: true,
        lazy: page(() => import("./app-layout")),
        children: [
          {
            // Errors inside an app tab keep the app layout.
            ErrorBoundary: () => <RouteError scope="app" />,
            children: [
              { index: true, lazy: page(() => import("@/features/number/number-screen")) },
              {
                path: "pay",
                caseSensitive: true,
                lazy: page(() => import("@/features/pay/pay-screen")),
              },
              {
                path: "activity",
                caseSensitive: true,
                lazy: page(() => import("@/features/activity/activity-screen")),
              },
            ],
          },
        ],
      },
    ],
  },
];
