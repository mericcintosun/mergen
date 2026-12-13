import { useId } from "react";
import { m, useReducedMotion } from "motion/react";
import { pathEase } from "@/lib/motion";
import { cn } from "@/lib/utils";

export interface LogoMarkProps {
  /** Side of the tile in pixels. */
  size?: number;
  withWordmark?: boolean;
  /**
   * Draw the arc when the logo first appears. Change `play` to draw it again
   * (the headers do this on hover). Off under reduced motion.
   */
  animated?: boolean;
  play?: number;
  className?: string;
}

/** Wordmark size that sits well next to a tile of the given size. */
function wordmarkSize(size: number): number {
  return Math.round(size * 0.61);
}

/**
 * The Mergen mark, drawn in code: an ink tile with a faint keypad grid, a clay
 * dot (a phone number), a pine square (a wallet) and the arc that joins them.
 * The tile is drawn in the opposite palette of the page, so it reads as one
 * solid block on paper and on graphite. The colours come from the --logo-*
 * variables in index.css. The wordmark is the product name, so it is not
 * translated.
 */
export function LogoMark({
  size = 32,
  withWordmark = false,
  animated = false,
  play = 0,
  className,
}: LogoMarkProps) {
  const titleId = useId();
  const reduce = useReducedMotion();
  const draw = animated && !reduce;

  const mark = (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      role={withWordmark ? undefined : "img"}
      aria-hidden={withWordmark ? true : undefined}
      aria-labelledby={withWordmark ? undefined : titleId}
      className="shrink-0"
    >
      {!withWordmark && <title id={titleId}>Mergen</title>}
      <rect width="32" height="32" rx="9" style={{ fill: "var(--logo-tile)" }} />
      <g style={{ fill: "var(--logo-ink)" }} opacity={0.2}>
        <circle cx="16" cy="9" r="1.3" />
        <circle cx="9" cy="16" r="1.3" />
        <circle cx="16" cy="16" r="1.3" />
        <circle cx="23" cy="16" r="1.3" />
        <circle cx="16" cy="23" r="1.3" />
        <circle cx="23" cy="23" r="1.3" />
      </g>
      {draw ? (
        <>
          <m.path
            key={`arc-${play}`}
            d="M9 23 C9 14.5 14.5 9 23 9"
            fill="none"
            strokeWidth={2.25}
            strokeLinecap="round"
            style={{ stroke: "var(--logo-ink)" }}
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.55, ease: pathEase, delay: 0.05 }}
          />
          <circle cx="9" cy="23" r="3.6" style={{ fill: "var(--logo-number)" }} />
          <m.rect
            key={`wallet-${play}`}
            x="19.5"
            y="5.5"
            width="7"
            height="7"
            rx="2"
            style={{ fill: "var(--logo-wallet)" }}
            initial={{ scale: 0.5, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: "spring", visualDuration: 0.3, bounce: 0.4, delay: 0.42 }}
          />
        </>
      ) : (
        <>
          <path
            d="M9 23 C9 14.5 14.5 9 23 9"
            fill="none"
            strokeWidth={2.25}
            strokeLinecap="round"
            style={{ stroke: "var(--logo-ink)" }}
          />
          <circle cx="9" cy="23" r="3.6" style={{ fill: "var(--logo-number)" }} />
          <rect
            x="19.5"
            y="5.5"
            width="7"
            height="7"
            rx="2"
            style={{ fill: "var(--logo-wallet)" }}
          />
        </>
      )}
    </svg>
  );

  if (!withWordmark) return <span className={cn("inline-flex", className)}>{mark}</span>;

  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      {mark}
      <span
        className="leading-none font-semibold tracking-[-0.02em]"
        style={{ fontSize: wordmarkSize(size) }}
      >
        Mergen
      </span>
    </span>
  );
}
