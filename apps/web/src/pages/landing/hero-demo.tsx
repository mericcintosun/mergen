import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, m, useInView, useReducedMotion } from "motion/react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  CountryButton,
  Keypad,
  LinkArc,
  NumberChip,
  NumberDisplay,
  type LinkArcState,
} from "@/components/brand";
import { textSwap } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { useSite } from "@/i18n";
import { DEMO_PREFIX } from "@/lib/demo";
import { WalletTag } from "./wallet-tag";

const AUTOPLAY = "215";
const AUTOPLAY_DELAY_MS = 700;
/** After a press on Replay the digits start almost at once: a button answers the press. */
const REPLAY_DELAY_MS = 120;
const AUTOPLAY_STEP_MS = 170;

/**
 * The hero illustration: a dialler built from the real product parts (the
 * keypad, the number display, the number chip and the arc). Typing the last
 * three digits plays the number-to-wallet arc. It is local only: no network
 * call, no address text, and every demo number "links".
 */
export function HeroDemo({ className }: { className?: string }) {
  const copy = useSite().landing.heroDemo;
  const rootRef = useRef<HTMLDivElement>(null);
  const fromRef = useRef<HTMLSpanElement>(null);
  const toRef = useRef<HTMLSpanElement>(null);
  const inView = useInView(rootRef, { amount: 0.4 });
  const reduce = useReducedMotion();

  const [digits, setDigits] = useState("");
  const [arc, setArc] = useState<LinkArcState>("idle");
  // True from the moment the bead lands on the wallet, a beat before the arc settles.
  const [landed, setLanded] = useState(false);
  const timers = useRef<number[]>([]);
  const played = useRef(false);

  const stopAutoplay = useCallback(() => {
    timers.current.forEach((id) => window.clearTimeout(id));
    timers.current = [];
  }, []);

  const autoplay = useCallback(
    (delay: number) => {
      stopAutoplay();
      setDigits("");
      if (reduce) {
        setDigits(AUTOPLAY);
        return;
      }
      AUTOPLAY.split("").forEach((_, i) => {
        timers.current.push(
          window.setTimeout(
            () => setDigits(AUTOPLAY.slice(0, i + 1)),
            delay + i * AUTOPLAY_STEP_MS,
          ),
        );
      });
    },
    [reduce, stopAutoplay],
  );

  // Play once, the first time the card is on screen.
  useEffect(() => {
    if (!inView || played.current) return;
    const id = window.setTimeout(() => {
      played.current = true;
      autoplay(AUTOPLAY_DELAY_MS);
    }, 0);
    return () => window.clearTimeout(id);
  }, [inView, autoplay]);

  useEffect(() => stopAutoplay, [stopAutoplay]);

  const complete = digits.length === 3;
  const e164 = `+44${DEMO_PREFIX}${digits}`;

  // A complete number plays the arc; anything shorter resets it.
  useEffect(() => {
    setLanded(false);
    if (!complete) {
      setArc("idle");
      return;
    }
    const t = window.setTimeout(() => setArc("linking"), reduce ? 0 : 140);
    return () => window.clearTimeout(t);
  }, [complete, e164, reduce]);

  const linked = landed || arc === "linked";

  const type = (d: string) => {
    stopAutoplay();
    setDigits((v) => (v.length >= 3 ? d : v + d));
  };

  return (
    <div
      ref={rootRef}
      role="group"
      aria-label={copy.region}
      className={cn(
        "rounded-[28px] bg-secondary/80 p-3 shadow-[inset_0_0_0_1px_var(--border)] sm:p-4",
        className,
      )}
    >
      <div className="flex h-9 items-center justify-between pr-0.5 pl-2">
        <span className="text-xs leading-4 font-medium text-muted-foreground">{copy.label}</span>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            // A press before the first run (the card just scrolled in) counts as that run.
            played.current = true;
            autoplay(REPLAY_DELAY_MS);
          }}
          className="h-8 gap-1.5 rounded-full px-3 text-[13px] text-muted-foreground hover:text-foreground"
        >
          <RotateCcw aria-hidden className="size-3.5" />
          {copy.replay}
        </Button>
      </div>

      <div className="mt-2 rounded-[20px] bg-card p-4 shadow-card sm:p-5">
        <NumberDisplay
          country="GB"
          national={`${DEMO_PREFIX}${digits}`}
          onCountryClick={() => {}}
          placeholder=""
          countrySlot={<CountryButton country="GB" disabled tabIndex={-1} aria-hidden />}
        />

        {/* The stage: number chip, arc, wallet. */}
        <div className="relative mt-5 flex items-center justify-between gap-3 pt-12 sm:gap-6">
          <LinkArc
            fromRef={fromRef}
            toRef={toRef}
            state={arc}
            onArrive={() => setLanded(true)}
            onDone={() => setArc("linked")}
          />
          <span ref={fromRef} className="relative inline-flex rounded-full">
            {complete ? (
              <NumberChip e164={e164} />
            ) : (
              <span
                aria-hidden
                className="inline-flex h-8 items-center rounded-full bg-muted px-3 font-mono text-[15px] leading-5 font-medium whitespace-nowrap text-muted-foreground nums"
              >
                +44 7700 900 {digits.padEnd(3, "·")}
              </span>
            )}
          </span>
          <WalletTag
            ref={toRef}
            label={
              <>
                <span className="max-sm:hidden">{copy.wallet}</span>
                <span className="sm:hidden">{copy.walletShort}</span>
              </>
            }
            state={linked ? "linked" : "empty"}
          />
        </div>

        <div className="relative mt-4 h-6 overflow-hidden" aria-live="polite">
          <AnimatePresence mode="popLayout" initial={false}>
            <m.p
              key={linked ? "linked" : "prompt"}
              {...textSwap}
              className={cn(
                "text-[15px] leading-6",
                linked ? "font-medium text-wallet-ink" : "text-muted-foreground",
              )}
            >
              {linked ? copy.linked : copy.prompt}
            </m.p>
          </AnimatePresence>
        </div>
      </div>

      <Keypad
        className="mt-3 sm:mt-4"
        disabled={!inView}
        labels={copy.keypad}
        onDigit={type}
        onBackspace={() => {
          stopAutoplay();
          setDigits((v) => v.slice(0, -1));
        }}
        onClear={() => {
          stopAutoplay();
          setDigits("");
        }}
        onPaste={(text) => {
          const only = text.replace(/\D/g, "");
          if (only) {
            stopAutoplay();
            setDigits(only.slice(-3));
          }
        }}
      />
    </div>
  );
}
