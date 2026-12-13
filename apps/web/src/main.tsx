import { StrictMode, useEffect, useState, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import { ThemeProvider } from "next-themes";
import { LazyMotion, MotionConfig } from "motion/react";
import { I18nextProvider } from "react-i18next";
import { TooltipProvider } from "@/components/ui/tooltip";
import { i18n } from "@/i18n";
import App from "@/App";
import { ThemeColorMeta } from "@/components/mergen/theme-toggle";
import { installPressThrough } from "@/lib/press-through";
import "@/index.css";

const motionFeatures = () => import("@/lib/motion-features").then((mod) => mod.default);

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
      import("@/screens/shell/app-toaster").then(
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

createRoot(root).render(
  <StrictMode>
    <I18nextProvider i18n={i18n}>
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
        {/* reducedMotion="user": transforms and layout animations turn off, opacity stays. */}
        <ThemeColorMeta />
        <MotionConfig reducedMotion="user">
          <LazyMotion features={motionFeatures}>
            <TooltipProvider delayDuration={300}>
              <App />
              <DeferredToaster />
            </TooltipProvider>
          </LazyMotion>
        </MotionConfig>
      </ThemeProvider>
    </I18nextProvider>
  </StrictMode>,
);
