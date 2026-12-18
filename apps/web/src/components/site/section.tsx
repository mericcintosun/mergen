import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface SectionProps {
  id?: string;
  /** paper: the page itself. card: a band of card stock between hairlines. */
  tone?: "paper" | "card";
  /** default: 144 px between sections on desktop, 88 px on phones. tight: about half. */
  spacing?: "default" | "tight";
  className?: string;
  children?: ReactNode;
  /** The section's title. A section without one on the page names itself with aria-label. */
  "aria-labelledby"?: string;
  "aria-label"?: string;
}

/**
 * One idea per section. Each section carries half the gap above and below, so
 * two neighbours sit 144 px apart on desktop and 88 px on phones. Put a
 * Container inside it.
 */
export function Section({
  id,
  tone = "paper",
  spacing = "default",
  className,
  children,
  "aria-labelledby": labelledBy,
  "aria-label": label,
}: SectionProps) {
  return (
    <section
      id={id}
      aria-labelledby={labelledBy}
      aria-label={label}
      data-slot="section"
      data-tone={tone}
      className={cn(
        "relative",
        spacing === "default" ? "py-11 md:py-[72px]" : "py-6 md:py-10",
        tone === "card" && "border-y border-border bg-card",
        className,
      )}
    >
      {children}
    </section>
  );
}
