/**
 * What every page stands in, in the browser and in the build that writes the pages ahead of time:
 * the words, and how things move. The look (light or dark) is the browser's own business and is
 * added in main.tsx.
 */
import type { ComponentProps, ReactNode } from "react";
import { LazyMotion, MotionConfig } from "motion/react";
import { I18nextProvider } from "react-i18next";
import { i18n } from "@/i18n";

export interface ProvidersProps {
  /** The code that moves things (lib/motion-features.ts). Without it, everything stands still. */
  motion: ComponentProps<typeof LazyMotion>["features"];
  children: ReactNode;
}

export function Providers({ motion, children }: ProvidersProps) {
  return (
    <I18nextProvider i18n={i18n}>
      {/* reducedMotion="user": transforms and layout animations turn off, opacity stays. */}
      <MotionConfig reducedMotion="user">
        <LazyMotion features={motion}>{children}</LazyMotion>
      </MotionConfig>
    </I18nextProvider>
  );
}
