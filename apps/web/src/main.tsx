import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ThemeProvider } from "next-themes";
import { LazyMotion, MotionConfig } from "motion/react";
import { I18nextProvider } from "react-i18next";
import { TooltipProvider } from "@/components/ui/tooltip";
import { i18n } from "@/i18n";
import App from "@/App";
import { ThemeColorMeta } from "@/components/mergen/theme-toggle";
import { AppToaster } from "@/screens/shell/app-toaster";
import { installPressThrough } from "@/lib/press-through";
import "@/index.css";

const motionFeatures = () => import("@/lib/motion-features").then((mod) => mod.default);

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
              <AppToaster />
            </TooltipProvider>
          </LazyMotion>
        </MotionConfig>
      </ThemeProvider>
    </I18nextProvider>
  </StrictMode>,
);
