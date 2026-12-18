import { StrictMode, useEffect, useLayoutEffect, useState, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import { ThemeProvider } from "next-themes";
import { startLanguage } from "@/i18n";
import App from "@/app/app";
import { Providers, type ProvidersProps } from "@/app/providers";
import { firstPageReady, keepFirstPagePlace } from "@/app/router";
import { ThemeColorMeta } from "@/components/brand/theme-toggle";
import { deliverEarlyPress } from "@/lib/early-press";
import { installPressThrough } from "@/lib/press-through";
import "./index.css";

/**
 * The toaster only ever shows a background event of the app (money arriving), and the
 * same event is listed on My number. So it stays out of the first script: an app address
 * fetches it at once, any other page fetches it when the browser is idle. Nothing can
 * raise a toast before then, because a payment needs a linked number first.
 */
function DeferredToaster() {
  const [Toaster, setToaster] = useState<ComponentType | null>(null);
  useEffect(() => {
    let cancelled = false;
    const load = () =>
      import("@/features/shell/app-toaster").then(
        (mod) => {
          if (!cancelled) setToaster(() => mod.AppToaster);
        },
        // Offline or blocked: the app works without toasts.
        () => undefined,
      );
    if (window.location.pathname.startsWith("/app")) {
      void load();
      return () => {
        cancelled = true;
      };
    }
    const idle = window.setTimeout(load, 1500);
    return () => {
      cancelled = true;
      window.clearTimeout(idle);
    };
  }, []);
  return Toaster ? <Toaster /> : null;
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root");

// A press that comes while the page is changing still counts (lib/press-through.ts).
installPressThrough();

/**
 * The page is there already: the build wrote its first screen into the HTML (prerender.tsx).
 * React takes its place in one step, so it starts only when it can draw the same page at once:
 * with the words of this language, the code of this page and the code that moves things.
 */
function Page({ motion }: Pick<ProvidersProps, "motion">) {
  // In the step in which the drawn page goes: nothing of it is seen again, and nothing waits.
  useLayoutEffect(() => {
    const html = document.documentElement;
    if (root!.hasAttribute("data-still")) html.setAttribute("data-drawn", "");
    root!.removeAttribute("data-still");
    // Set by index.html when it sent the visitor on to the address of their language. Whoever is
    // still here (offline) gets that page in this one.
    html.style.removeProperty("visibility");
  }, []);
  useEffect(() => deliverEarlyPress(), []);
  return (
    <StrictMode>
      {/* Paper and ink is the look of a first visit, whatever the system setting. The switch in
          every header changes it, and the choice is remembered on this device. */}
      {/* The first-paint theme class is set by the inline script in index.html; next-themes'
          own script tag is marked as a data block because React never runs it on the client. */}
      <ThemeProvider
        attribute="class"
        defaultTheme="light"
        enableSystem
        disableTransitionOnChange
        scriptProps={{ type: "application/json" }}
      >
        <ThemeColorMeta />
        <Providers motion={motion}>
          <App />
          <DeferredToaster />
        </Providers>
      </ThemeProvider>
    </StrictMode>
  );
}

const loadMotion = () => import("@/lib/motion-features").then((mod) => mod.default);
void Promise.all([
  // When it cannot be loaded (offline, blocked) the page is drawn all the same, and stands still.
  loadMotion().catch(() => loadMotion),
  startLanguage(),
  firstPageReady,
]).then(([motion]) => {
  keepFirstPagePlace();
  createRoot(root).render(<Page motion={motion} />);
});
