import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface AppShellProps {
  header: ReactNode;
  children: ReactNode;
  /**
   * The trail pill. Below 1280 px it sits in the flow under the screen, so it never
   * covers a button; from 1280 px it floats bottom-left in the empty gutter, and the
   * column keeps enough bottom space (safe area included) for it.
   */
  trail?: ReactNode;
  className?: string;
}

/** One column of at most 440 px, centred, under a quiet header. */
export function AppShell({ header, children, trail, className }: AppShellProps) {
  return (
    <div data-slot="app-shell" className={cn("relative z-[1] flex min-h-dvh flex-col", className)}>
      {header}
      <main
        id="main"
        className="mx-auto w-full max-w-[440px] flex-1 px-5 pt-2 pb-8 sm:px-6 sm:pt-6 xl:px-0 xl:pb-[calc(7rem+env(safe-area-inset-bottom))]"
      >
        {children}
      </main>
      {trail && (
        <div className="pointer-events-none mx-auto flex w-full max-w-[440px] justify-center px-5 pb-[max(1.5rem,calc(env(safe-area-inset-bottom)+0.75rem))] sm:px-6 xl:fixed xl:inset-x-0 xl:bottom-[max(1.5rem,env(safe-area-inset-bottom))] xl:z-40 xl:mx-0 xl:max-w-none xl:justify-start xl:px-6 xl:pb-0">
          {trail}
        </div>
      )}
    </div>
  );
}
