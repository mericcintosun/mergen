import { useEffect, useRef, useState } from "react";
import { AnimatePresence, m, useInView, useReducedMotion } from "motion/react";
import {
  AnimatedNumber,
  DrawnCheck,
  LinkArc,
  NumberChip,
  type LinkArcState,
} from "@/components/mergen";
import { enter, settle } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { DEMO_NUMBER, noAddress as copy } from "@/content/landing";
import { MONEY_FORMAT, formatMoney } from "@/state/money";

const AMOUNT = 10;

/**
 * A drawing of a wallet's Send screen with a phone number in the To field,
 * joined by the arc to the "money arrived" moment on the other side. It plays
 * once when it scrolls into view; under reduced motion it starts finished.
 */
export function SendFigure({ className }: { className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const fromRef = useRef<HTMLSpanElement>(null);
  const toRef = useRef<HTMLSpanElement>(null);
  const reduce = useReducedMotion();
  const inView = useInView(ref, { amount: 0.5, once: true });
  const [arc, setArc] = useState<LinkArcState>(reduce ? "linked" : "idle");
  const [arrived, setArrived] = useState(Boolean(reduce));

  useEffect(() => {
    if (!inView || reduce) return;
    const t = window.setTimeout(() => setArc("linking"), 300);
    return () => window.clearTimeout(t);
  }, [inView, reduce]);

  return (
    <div
      ref={ref}
      aria-hidden
      className={cn(
        "relative grid gap-24 rounded-[28px] bg-secondary/80 p-5 shadow-[inset_0_0_0_1px_var(--border)] sm:p-10 md:grid-cols-2 md:gap-28 lg:px-16 lg:py-14",
        className,
      )}
    >
      <LinkArc
        fromRef={fromRef}
        toRef={toRef}
        state={arc}
        onArrive={() => setArrived(true)}
        onDone={() => setArc("linked")}
      />

      {/* The Send screen. */}
      <div className="relative flex flex-col rounded-[20px] bg-card p-5 shadow-lift sm:p-6">
        <p className="text-[17px] leading-6 font-semibold">{copy.figure.send}</p>
        <p className="mt-5 text-[13px] leading-[18px] font-medium text-muted-foreground">
          {copy.figure.to}
        </p>
        <div className="mt-1.5 flex h-12 items-center rounded-xl px-2 ring-1 ring-input/50">
          <NumberChip ref={fromRef} e164={DEMO_NUMBER} />
        </div>
        <p className="mt-4 text-[13px] leading-[18px] font-medium text-muted-foreground">
          {copy.figure.amount}
        </p>
        <p className="mt-1 font-mono text-[28px] leading-9 font-medium tracking-[-0.02em] nums">
          {formatMoney(AMOUNT, "USDC")}
        </p>
        <div className="mt-6 grid h-11 place-items-center rounded-xl bg-primary text-[15px] font-medium text-primary-foreground">
          {copy.figure.button}
        </div>
      </div>

      {/* The other side: the money arrives. */}
      <div className="relative flex flex-col items-start justify-center rounded-[20px] bg-card p-5 shadow-card sm:p-6 md:self-center">
        <span
          ref={toRef}
          className={cn(
            "grid size-11 place-items-center rounded-full transition-colors duration-300",
            arrived ? "bg-wallet-tint text-wallet-ink" : "bg-muted text-transparent",
          )}
        >
          {arrived && <DrawnCheck size={20} />}
        </span>
        <div className="mt-5 min-h-[92px]">
          <AnimatePresence initial={false}>
            {arrived && (
              <m.div
                initial={reduce ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0, transition: { y: settle, opacity: enter } }}
              >
                <p className="text-[15px] leading-5 font-medium">{copy.figure.arrived}</p>
                <p className="mt-1 font-mono text-[28px] leading-9 font-medium tracking-[-0.02em] text-wallet-ink">
                  +<AnimatedNumber value={AMOUNT} locale="en" format={MONEY_FORMAT.USDC} />
                </p>
                <p className="mt-1 text-[13px] leading-[18px] text-muted-foreground">
                  {copy.figure.from}
                </p>
              </m.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
