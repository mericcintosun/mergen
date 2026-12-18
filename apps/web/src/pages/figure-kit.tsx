import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { m, useInView, useReducedMotion } from "motion/react";
import { RotateCcw, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DrawnCheck } from "@/components/brand";
import { press } from "@/lib/motion";
import { cn } from "@/lib/utils";

/**
 * The quiet surface every figure sits on: a sheet of paper a shade darker than the page. On
 * graphite it is darker than card stock as well, so the cards on it still stand out.
 */
export const panel = "rounded-[28px] bg-muted/70 ring-1 ring-border dark:bg-card/45";

/**
 * Plays a figure's phases once, when it scrolls into view. `delays` are the
 * times (ms from the start) at which each next phase begins, so the final
 * phase is delays.length. Under reduced motion the figure shows its final
 * phase straight away: a static picture of the end state.
 */
export function useSequence(delays: readonly number[]) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.55 });
  const reduce = useReducedMotion() ?? false;
  const [run, setRun] = useState(0);
  const [phase, setPhase] = useState(0);
  const final = delays.length;
  const key = delays.join(",");

  useEffect(() => {
    if (reduce || !inView) return;
    setPhase(0);
    const ids = key.split(",").map((d, i) => window.setTimeout(() => setPhase(i + 1), Number(d)));
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, [inView, run, reduce, key]);

  return {
    ref,
    phase: reduce ? final : phase,
    run,
    started: reduce || inView,
    replay: () => setRun((r) => r + 1),
  };
}

/** A panel with one figure in its middle. */
export function Stage({
  children,
  className,
  ref,
}: {
  children: ReactNode;
  className?: string;
  ref?: Ref<HTMLDivElement>;
}) {
  return (
    <div
      ref={ref}
      className={cn(
        // The ratio is a preference, not a limit: with min-height auto and overflow clip (not
        // hidden, which would make this a scroll container) a figure taller than the ratio
        // allows makes the stage taller instead of being cut off.
        "relative flex min-h-[340px] w-full items-center justify-center overflow-clip px-5 py-10 sm:aspect-[4/3] sm:min-h-auto sm:px-10",
        panel,
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Card stock with an index tab on its top edge, like the number card. */
export function IndexCard({
  tab,
  tone = "ink",
  ruled = false,
  children,
  className,
}: {
  tab: string;
  tone?: "ink" | "muted";
  /** The faint lines of an index card, for text set in 28 px lines. */
  ruled?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("relative mt-[22px] rounded-[20px] bg-card shadow-lift", className)}>
      <div
        className={cn(
          "absolute -top-[22px] left-6 flex h-[22px] items-center rounded-t-[10px] bg-card px-3 text-xs leading-4 font-medium shadow-card [clip-path:inset(-6px_-6px_0_-6px)]",
          tone === "ink" ? "text-foreground" : "text-muted-foreground",
        )}
      >
        {tab}
      </div>
      <div className={cn("rounded-[20px] px-5 py-5 sm:px-6", ruled && "index-rules")}>
        {children}
      </div>
    </div>
  );
}

/** Restarts a figure. Quiet: a ghost icon button in the stage corner. */
export function ReplayButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="absolute top-3 right-3 z-30 size-10 rounded-full text-muted-foreground hover:text-foreground"
      asChild
    >
      <m.button whileTap={{ scale: 0.92 }} transition={press}>
        <RotateCcw className="size-4" aria-hidden />
      </m.button>
    </Button>
  );
}

/** waiting: no check yet. off: the number left it. empty: no number has reached it. */
export type WalletPillState = "waiting" | "linked" | "off" | "empty";

/** A wallet as a simple pine pill: no address, just "Your wallet". */
export function WalletPill({
  label,
  state = "linked",
  ref,
  className,
}: {
  label: string;
  state?: WalletPillState;
  ref?: Ref<HTMLSpanElement>;
  className?: string;
}) {
  return (
    <span
      ref={ref}
      className={cn(
        "relative inline-flex h-10 items-center gap-2 rounded-full pr-4 pl-1.5 text-[15px] leading-5 font-medium whitespace-nowrap transition-[filter,opacity,color,background-color] duration-300",
        state === "empty"
          ? "text-muted-foreground outline-[1.5px] -outline-offset-[1.5px] outline-foreground/25 outline-dashed"
          : "bg-wallet-tint text-wallet-ink",
        state === "off" && "opacity-60 saturate-0",
        className,
      )}
    >
      <span
        className={cn(
          "flex size-7 items-center justify-center rounded-full transition-colors duration-300",
          state === "empty" ? "bg-foreground/10 text-foreground/60" : "bg-wallet text-wallet-tint",
        )}
      >
        <Wallet className="size-3.5" aria-hidden strokeWidth={2.2} />
      </span>
      {label}
      {state === "linked" && <DrawnCheck size={15} className="-mr-1" />}
    </span>
  );
}
