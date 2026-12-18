import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface AppShellProps {
  header: ReactNode;
  children: ReactNode;
  /**
   * What the page does with a large screen. `narrow` stays one column. `wide` has two, side by
   * side. `first` is the first screen: two columns in the middle of the page.
   */
  layout?: "narrow" | "wide" | "first";
  className?: string;
}

/** One column of at most 440 px, centred, under a quiet header. A large screen can have two. */
export function AppShell({ header, children, layout = "narrow", className }: AppShellProps) {
  return (
    <div data-slot="app-shell" className={cn("relative z-[1] flex min-h-dvh flex-col", className)}>
      {header}
      <main
        id="main"
        className={cn(
          "mx-auto w-full max-w-[440px] flex-1 px-5 pt-2 pb-[max(2rem,calc(env(safe-area-inset-bottom)+1rem))] sm:px-6 sm:pt-6 xl:px-0",
          layout === "wide" && "lg:max-w-[960px]",
          layout === "first" && "lg:flex lg:max-w-[1040px] lg:flex-col lg:justify-center lg:pb-24",
        )}
      >
        {children}
      </main>
    </div>
  );
}
