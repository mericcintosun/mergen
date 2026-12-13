import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface ContainerProps {
  /** narrow: 720 px of content, for prose. default: 1120 px, the site grid. */
  size?: "narrow" | "default";
  className?: string;
  children?: ReactNode;
}

/**
 * The page column. Gutters are 20 px on phones and 24 px from 640 px up, so the
 * content itself is at most 720 or 1120 px wide.
 */
export function Container({ size = "default", className, children }: ContainerProps) {
  return (
    <div
      data-slot="container"
      className={cn(
        "mx-auto w-full px-5 sm:px-6",
        size === "narrow" ? "max-w-[768px]" : "max-w-[1168px]",
        className,
      )}
    >
      {children}
    </div>
  );
}
