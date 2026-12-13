/**
 * Mergen: the router provider. Routes, layouts and lazy pages live in
 * ./router.tsx. Navigations run inside React transitions, so <ViewTransition>
 * can animate them where the browser supports it.
 *
 * The first page of a visit is the exception: it has no page before it, so it
 * is drawn at once, with no transition. The router loads that page's code
 * before anything is drawn (there was nothing to show in the meantime either),
 * and the provider mounts with the page ready. Mounting it earlier made the
 * page arrive inside a React transition, which faded it in over a quarter of a
 * second, and for that long the page took no presses (see lib/press-through.ts).
 */
import { useSyncExternalStore } from "react";
import { RouterProvider } from "react-router";
import { router } from "@/router";

/** True once the code of the first page has loaded. It never goes back to false. */
const firstPageReady = () => router.state.initialized;
const onRouterChange = (notify: () => void) => router.subscribe(notify);

export default function App() {
  const ready = useSyncExternalStore(onRouterChange, firstPageReady);
  if (!ready) return null;
  return <RouterProvider router={router} useTransitions />;
}
