import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import {
  AnimatePresence,
  animate,
  m,
  useMotionValue,
  useTransform,
  type AnimationPlaybackControls,
} from "motion/react";
import { buttonVariants } from "@/components/ui/button";
import { snap, textSwap } from "@/lib/motion";
import { cn } from "@/lib/utils";

export interface HoldToConfirmProps {
  label: string;
  holdingLabel?: string;
  /** Read by screen readers, e.g. "Press and hold to send 1 XLM". */
  description: string;
  durationMs?: number;
  onConfirm: () => void;
  disabled?: boolean;
  className?: string;
}

/** How long the holding words stay after the button was let go too early. */
const TOO_EARLY_MS = 1500;

/**
 * The primary button for a deliberate act. Hold the pointer, Space or Enter
 * for durationMs: a pine fill sweeps across (clip-path, not a transform, so
 * it stays as plain progress feedback under reduced motion). Releasing early
 * drains it and nothing is done; the holding words stay a moment longer, so
 * that somebody who only tapped learns what the button wants.
 */
export function HoldToConfirm({
  label,
  holdingLabel,
  description,
  durationMs = 800,
  onConfirm,
  disabled = false,
  className,
}: HoldToConfirmProps) {
  const descId = useId();
  const progress = useMotionValue(0);
  const clip = useTransform(progress, (v) => `inset(0 ${(1 - v) * 100}% 0 0 round 12px)`);
  const [holding, setHolding] = useState(false);
  const [tooEarly, setTooEarly] = useState(false);
  const tooEarlyTimer = useRef<number | undefined>(undefined);
  const anim = useRef<AnimationPlaybackControls | null>(null);
  const confirmed = useRef(false);
  const confirmRef = useRef(onConfirm);
  useEffect(() => {
    confirmRef.current = onConfirm;
  });
  useEffect(
    () => () => {
      anim.current?.stop();
      window.clearTimeout(tooEarlyTimer.current);
    },
    [],
  );

  function start() {
    if (disabled || confirmed.current) return;
    window.clearTimeout(tooEarlyTimer.current);
    setTooEarly(false);
    setHolding(true);
    anim.current?.stop();
    const remaining = (1 - progress.get()) * durationMs;
    anim.current = animate(progress, 1, {
      duration: remaining / 1000,
      ease: "linear",
      onComplete: () => {
        confirmed.current = true;
        setHolding(false);
        navigator.vibrate?.(10);
        confirmRef.current();
      },
    });
  }

  function release() {
    if (confirmed.current) return;
    // The focus can also leave a button that nobody was holding.
    if (holding) {
      setTooEarly(true);
      tooEarlyTimer.current = window.setTimeout(() => setTooEarly(false), TOO_EARLY_MS);
    }
    setHolding(false);
    anim.current?.stop();
    anim.current = animate(progress, 0, snap);
  }

  // Re-arm if the button is reused after a confirm (for example after "Try again").
  useEffect(() => {
    if (!disabled) return;
    anim.current?.stop();
    progress.set(0);
    confirmed.current = false;
  }, [disabled, progress]);

  function onKeyDown(e: KeyboardEvent) {
    if (e.key !== " " && e.key !== "Enter") return;
    e.preventDefault();
    if (e.repeat) return;
    start();
  }
  function onKeyUp(e: KeyboardEvent) {
    if (e.key !== " " && e.key !== "Enter") return;
    e.preventDefault();
    release();
  }
  function onPointerDown(e: PointerEvent<HTMLButtonElement>) {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    start();
  }

  const text = (holding || tooEarly) && holdingLabel ? holdingLabel : label;

  return (
    <>
      <button
        type="button"
        data-slot="button"
        data-variant="default"
        data-holding={holding}
        aria-describedby={descId}
        disabled={disabled}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
        onBlur={release}
        onPointerDown={onPointerDown}
        onPointerUp={release}
        onPointerCancel={release}
        onContextMenu={(e) => e.preventDefault()}
        className={cn(
          buttonVariants({ variant: "default" }),
          "relative h-12 w-full touch-none overflow-hidden rounded-xl px-5 text-base font-semibold select-none hover:bg-primary active:translate-y-0",
          className,
        )}
      >
        <Label text={text} />
        {/* The fill: pine sweeping left to right, with its own copy of the label so the text colour flips as it passes. */}
        <m.span
          aria-hidden
          className="pointer-events-none absolute inset-0 flex items-center justify-center bg-wallet text-primary-foreground dark:text-primary-foreground"
          style={{ clipPath: clip }}
        >
          <Label text={text} />
        </m.span>
      </button>
      <span id={descId} className="sr-only">
        {description}
      </span>
      <span role="status" className="sr-only">
        {tooEarly ? holdingLabel : ""}
      </span>
    </>
  );
}

function Label({ text }: { text: string }) {
  return (
    <span className="relative inline-grid overflow-hidden">
      <AnimatePresence mode="popLayout" initial={false}>
        <m.span key={text} className="col-start-1 row-start-1 whitespace-nowrap" {...textSwap}>
          {text}
        </m.span>
      </AnimatePresence>
    </span>
  );
}
