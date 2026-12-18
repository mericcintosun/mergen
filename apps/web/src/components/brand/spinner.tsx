import { cn } from "@/lib/utils";

export interface SpinnerProps {
  className?: string;
}

/**
 * The small ring spinner: the only looping animation in the app, shown only
 * while a real network step is pending. Under reduced motion the ring is
 * static (a three-quarter arc still reads as "in progress").
 */
export function Spinner({ className }: SpinnerProps) {
  return (
    <svg
      viewBox="0 0 20 20"
      aria-hidden
      className={cn("size-4 shrink-0 motion-safe:animate-spin", className)}
      fill="none"
    >
      <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeOpacity={0.18} strokeWidth={2} />
      <path
        d="M10 2.5a7.5 7.5 0 0 1 7.5 7.5"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
      />
    </svg>
  );
}
