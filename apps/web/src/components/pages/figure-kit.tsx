import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { m, useInView, useReducedMotion } from "motion/react";
import { RotateCcw, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DrawnCheck } from "@/components/mergen";
import { press } from "@/lib/motion";
import { cn } from "@/lib/utils";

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

/** The quiet surface a figure sits on: a sheet of paper a shade darker than the page. */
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
        "relative flex min-h-[340px] w-full items-center justify-center overflow-clip rounded-[28px] bg-muted/70 px-5 py-10 ring-1 ring-border sm:aspect-[4/3] sm:min-h-auto sm:px-10",
        className,
      )}
    >
      {children}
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

export type WalletPillState = "waiting" | "linked" | "off";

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
        "relative inline-flex h-10 items-center gap-2 rounded-full bg-wallet-tint pr-4 pl-1.5 text-[15px] leading-5 font-medium whitespace-nowrap text-wallet-ink transition-[filter,opacity] duration-300",
        state === "off" && "opacity-60 saturate-0",
        className,
      )}
    >
      <span className="flex size-7 items-center justify-center rounded-full bg-wallet text-wallet-tint">
        <Wallet className="size-3.5" aria-hidden strokeWidth={2.2} />
      </span>
      {label}
      {state === "linked" && <DrawnCheck size={15} className="-mr-1" />}
    </span>
  );
}
