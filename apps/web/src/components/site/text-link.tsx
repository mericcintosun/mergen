import type { ComponentProps, ReactNode } from "react";
import { NavLink, type To } from "react-router";
import { cn } from "@/lib/utils";

export interface TextLinkProps {
  to: To;
  /** Match only this exact path for the current-page state (default true). */
  end?: boolean;
  /**
   * A link that stands alone in the page (not in a nav) keeps a faint rule at
   * rest, so it reads as a link before it is hovered.
   */
  standalone?: boolean;
  className?: string;
  children?: ReactNode;
  onClick?: ComponentProps<typeof NavLink>["onClick"];
}

/**
 * Classes for a text link: a 1 px rule grows from the left on hover and stays
 * under the current page. Instant under reduced motion. Exported so plain
 * anchors can share the look.
 */
export const textLinkClass = cn(
  "relative inline-flex items-center rounded-sm text-foreground",
  "after:pointer-events-none after:absolute after:inset-x-0 after:-bottom-0.5 after:h-px after:origin-left after:scale-x-0 after:bg-current",
  "after:transition-transform after:duration-200 after:ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:after:transition-none",
  "hover:after:scale-x-100 focus-visible:after:scale-x-100 aria-[current=page]:after:scale-x-100",
);

/** The faint resting rule of a standalone link; the growing rule draws over it. */
const standaloneClass =
  "before:pointer-events-none before:absolute before:inset-x-0 before:-bottom-0.5 before:h-px before:bg-current before:opacity-25";

/** An inline router link with the growing underline. */
export function TextLink({
  to,
  end = true,
  standalone = false,
  className,
  children,
  onClick,
}: TextLinkProps) {
  return (
    <NavLink
      to={to}
      end={end}
      onClick={onClick}
      className={cn(textLinkClass, standalone && standaloneClass, className)}
    >
      {children}
      {/* A taller place to tap; the line of text itself stays as it is. */}
      <span aria-hidden className="absolute inset-x-0 -inset-y-3" />
    </NavLink>
  );
}
