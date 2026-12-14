import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  AnimatePresence,
  animate,
  m,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from "motion/react";
import { ChevronsRight } from "lucide-react";
import { AnimatedNumber, LinkArc, NumberCard, type LinkArcState } from "@/components/mergen";
import { enter, exit, morph, pathEase } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { DEMO_AMOUNT, DEMO_NUMBER, steps as copy } from "@/content/landing";
import { MONEY_FORMAT } from "@/state/money";

/** -1 is "before the story starts": an empty card and an empty wallet slot. */
export type StoryStep = -1 | 0 | 1 | 2;

export interface StoryFigureProps {
  step: StoryStep;
  className?: string;
}

const HANDLE = 48;
const PAD = 4;

/** A drawing of the "Slide to unlink" control. It slides by itself on step three. */
function SlideDrawing({ on, animateIt }: { on: boolean; animateIt: boolean }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [max, setMax] = useState(0);
  const x = useMotionValue(0);

  useLayoutEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const measure = () => setMax(Math.max(0, el.clientWidth - HANDLE - PAD * 2));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const target = on ? max : 0;
    if (!animateIt) {
      x.set(target);
      return;
    }
    const c = animate(x, target, { duration: on ? 0.6 : 0.3, ease: pathEase });
    return () => c.stop();
  }, [on, max, animateIt, x]);

  const progress = useTransform(x, (v) => (max > 0 ? Math.min(1, v / max) : 0));
  const fill = useTransform(x, (v) => v + HANDLE + PAD);
  const labelOpacity = useTransform(progress, [0, 0.5], [1, 0]);
  const fillOpacity = useTransform(progress, [0, 1], [0.3, 1]);
  const doneOpacity = useTransform(progress, [0.75, 1], [0, 1]);

  return (
    <div
      ref={trackRef}
      aria-hidden
      className="relative h-14 w-full overflow-hidden rounded-full bg-muted p-1 shadow-[inset_0_1px_2px_rgb(23_24_26/0.06)]"
    >
      <m.div
        className="absolute inset-y-0 left-0 rounded-full bg-destructive/15"
        style={{ width: fill, opacity: fillOpacity }}
      />
      <m.span
        className="absolute inset-0 flex items-center justify-center pl-12 text-[15px] font-medium text-muted-foreground"
        style={{ opacity: labelOpacity }}
      >
        {copy.figure.slide}
      </m.span>
      <m.span
        className="absolute inset-y-0 left-6 flex items-center text-[15px] font-medium text-destructive"
        style={{ opacity: doneOpacity }}
      >
        {copy.figure.unlinked}
      </m.span>
      <m.span
        className="relative z-10 grid size-12 place-items-center rounded-full bg-card text-destructive shadow-lift"
        style={{ x }}
      >
        <ChevronsRight className="size-5" />
      </m.span>
    </div>
  );
}

/**
 * The figure for the three-step story, built from the real number card and
 * arc: a number card, the thread to a wallet, and the unlink slider. Each
 * change of `step` plays its own short animation; the first render is static,
 * so a figure mounted at a step simply shows that step.
 */
export function StoryFigure({ step, className }: StoryFigureProps) {
  const reduce = useReducedMotion();
  const fromRef = useRef<HTMLSpanElement>(null);
  const toRef = useRef<HTMLSpanElement>(null);
  const shown = useRef(step);
  const [moving, setMoving] = useState(false);

  const [arc, setArc] = useState<LinkArcState>(step === 0 || step === 1 ? "linked" : "idle");
  const [amount, setAmount] = useState(step >= 1 ? DEMO_AMOUNT : 0);
  const [revoked, setRevoked] = useState(step === 2);

  useEffect(() => {
    // The first render (and React's dev re-run) shows the step as it is.
    if (shown.current === step) return;
    shown.current = step;
    setMoving(true);
    const timers: number[] = [];
    const at = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, reduce ? 0 : ms));

    if (step === -1) {
      setArc("idle");
      setAmount(0);
      setRevoked(false);
    } else if (step === 0) {
      setRevoked(false);
      setAmount(0);
      at(260, () => setArc("linking"));
    } else if (step === 1) {
      setRevoked(false);
      setArc("linking");
      at(820, () => setAmount(DEMO_AMOUNT));
    } else {
      // A fast scroll can skip step two: the money has still arrived.
      setAmount(DEMO_AMOUNT);
      // The handle slides first; then the number turns off and the thread is cut.
      at(560, () => {
        setRevoked(true);
        setArc("cut");
      });
    }
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, [step, reduce]);

  const hasNumber = step >= 0;
  const walletOn = step >= 0;

  return (
    <div
      aria-hidden
      className={cn(
        "rounded-[28px] bg-secondary/80 p-4 pr-14 shadow-[inset_0_0_0_1px_var(--border)] sm:p-8 sm:pr-20",
        className,
      )}
    >
      <div className="relative">
        <LinkArc
          fromRef={fromRef}
          toRef={toRef}
          state={arc}
          lift={72}
          onDone={() => setArc((s) => (s === "linking" ? "linked" : s))}
        />

        <div className="relative">
          <NumberCard
            e164={hasNumber ? DEMO_NUMBER : null}
            state={!hasNumber ? "placeholder" : revoked ? "revoked" : "owned"}
            className="max-sm:[&_p]:text-[24px]"
          />
          <span ref={fromRef} className="absolute top-[calc(50%+11px)] right-0 block size-0" />
        </div>

        <div
          className={cn(
            "relative mt-10 flex min-h-[72px] items-center justify-between gap-4 rounded-[20px] px-5 py-4 transition-[background-color,box-shadow] duration-300",
            walletOn
              ? "bg-card shadow-card"
              : "outline-[1.5px] -outline-offset-[1.5px] outline-foreground/15 outline-dashed",
          )}
        >
          <span className="flex items-center gap-3">
            <span
              className={cn(
                "grid size-9 place-items-center rounded-[10px] transition-colors duration-300",
                walletOn ? "bg-wallet" : "bg-foreground/8",
              )}
            >
              <span
                className={cn(
                  "size-3 rounded-[4px] transition-colors duration-300",
                  walletOn ? "bg-wallet-tint" : "bg-card",
                )}
              />
            </span>
            <span
              className={cn(
                "text-[15px] leading-5 font-medium whitespace-nowrap",
                walletOn ? "text-foreground" : "text-muted-foreground",
              )}
            >
              {copy.figure.wallet}
            </span>
          </span>

          <AnimatePresence initial={false}>
            {step >= 1 && (
              <m.span
                key="received"
                className="flex flex-col items-end"
                initial={moving ? { opacity: 0, x: 8 } : false}
                animate={{ opacity: 1, x: 0, transition: { x: morph, opacity: enter } }}
                exit={{ opacity: 0, transition: exit }}
              >
                <span className="text-xs leading-4 whitespace-nowrap text-muted-foreground">
                  {copy.figure.received}
                  <span className="max-sm:hidden"> · {copy.figure.justNow}</span>
                </span>
                <span className="font-mono text-xl leading-7 font-medium whitespace-nowrap text-wallet-ink">
                  +<AnimatedNumber value={amount} locale="en" format={MONEY_FORMAT.USDC} />
                </span>
              </m.span>
            )}
          </AnimatePresence>
          <span ref={toRef} className="absolute top-1/2 right-0 block size-0" />
        </div>

        <div className="mt-6">
          <SlideDrawing on={step === 2} animateIt={moving && !reduce} />
        </div>
      </div>
    </div>
  );
}
