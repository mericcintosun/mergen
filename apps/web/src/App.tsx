/**
 * Mergen: the router provider. Routes, layouts and lazy pages live in
 * ./router.tsx. Navigations run inside React transitions, so <ViewTransition>
 * can animate them where the browser supports it.
 */
import { RouterProvider } from "react-router";
import { router } from "@/router";

export default function App() {
  return <RouterProvider router={router} useTransitions />;
}
