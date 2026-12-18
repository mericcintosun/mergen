/**
 * Mergen: the router provider. Routes and lazy pages live in ./routes.tsx. Navigations run
 * inside React transitions, so <ViewTransition> can animate them where the browser supports it.
 *
 * The first page of a visit is the exception: it has no page before it, so it is drawn at once,
 * with no transition. main.tsx therefore mounts this only when the code of that page is there.
 * Mounting it earlier made the page arrive inside a React transition, which faded it in over a
 * quarter of a second, and for that long the page took no presses (see lib/press-through.ts).
 */
import { RouterProvider } from "react-router";
import { router } from "./router";

export default function App() {
  return <RouterProvider router={router} useTransitions />;
}
