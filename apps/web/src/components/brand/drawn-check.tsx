import { m, useReducedMotion } from "motion/react";
import { easeOut } from "@/lib/motion";
import { cn } from "@/lib/utils";

export interface DrawnCheckProps {
  size?: number;
  /** Seconds before the stroke starts drawing. */
  delay?: number;
  className?: string;
}

/** A check that draws itself once (200 ms). Static under reduced motion. */
export function DrawnCheck({ size = 16, delay = 0, className }: DrawnCheckProps) {
  const reduce = useReducedMotion();
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      aria-hidden
      className={cn("shrink-0", className)}
      fill="none"
    >
      <m.path
        d="M3.5 8.5 L6.75 11.5 L12.5 4.75"
        stroke="currentColor"
        strokeWidth={1.9}
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={reduce ? false : { pathLength: 0, opacity: 0 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{
          pathLength: { duration: 0.2, delay, ease: easeOut },
          opacity: { duration: 0.01, delay },
        }}
      />
    </svg>
  );
}
