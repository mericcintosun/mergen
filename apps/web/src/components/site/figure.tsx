import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface FigureProps {
  caption?: ReactNode;
  className?: string;
  children?: ReactNode;
}

/** A product figure with an optional one-line caption under it. */
export function Figure({ caption, children, className }: FigureProps) {
  return (
    <figure data-slot="figure" className={cn("flex flex-col gap-3", className)}>
      {children}
      {caption && (
        <figcaption className="max-w-[56ch] text-[13px] leading-[18px] text-muted-foreground">
          {caption}
        </figcaption>
      )}
    </figure>
  );
}
