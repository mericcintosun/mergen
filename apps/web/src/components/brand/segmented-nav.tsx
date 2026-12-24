import { m } from "motion/react";
import { NavLink } from "react-router";
import { snap } from "@/lib/motion";
import { cn } from "@/lib/utils";

export interface SegmentedNavProps {
  items: { to: string; label: string; end?: boolean }[];
  layoutId: string;
  "aria-label": string;
  /** Turns the links off, e.g. while a payment is being sent. */
  disabled?: boolean;
  className?: string;
}

/**
 * Two routes shown as one segmented control. Each item is a real link (so
 * back, forward and new tabs work); the card-stock highlight slides between
 * them with layoutId on the snap spring. The current link has aria-current.
 */
export function SegmentedNav({
  items,
  layoutId,
  "aria-label": ariaLabel,
  disabled = false,
  className,
}: SegmentedNavProps) {
  return (
    <nav
      aria-label={ariaLabel}
      className={cn(
        "relative grid w-full auto-cols-fr grid-flow-col rounded-full bg-muted p-1",
        className,
      )}
    >
      {items.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          aria-disabled={disabled || undefined}
          tabIndex={disabled ? -1 : undefined}
          onClick={(e) => {
            if (disabled) e.preventDefault();
          }}
          className={({ isActive }) =>
            cn(
              "relative grid h-11 place-items-center rounded-full px-1 text-[15px] font-medium transition-colors duration-200 select-none",
              isActive ? "text-foreground" : "text-muted-foreground hover:text-foreground",
              disabled && "pointer-events-none",
            )
          }
        >
          {({ isActive }) => (
            <>
              {isActive && (
                <m.span
                  layoutId={layoutId}
                  aria-hidden
                  className="absolute inset-0 rounded-full bg-card shadow-card dark:bg-foreground/10"
                  transition={snap}
                />
              )}
              <span className="relative">{item.label}</span>
            </>
          )}
        </NavLink>
      ))}
    </nav>
  );
}
