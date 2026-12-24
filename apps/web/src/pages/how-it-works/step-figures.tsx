/**
 * The four /how-it-works figures, drawn in code from the product's own pieces: the number
 * card, the arc and the wallet. The first three play once when they scroll into view and can
 * be replayed; the fourth does what the visitor chooses. They are pictures: nothing here
 * calls the network, and the number is a made-up demo number.
 */
import { useRef, useState, type ReactNode, type Ref } from "react";
import { AnimatePresence, m, useReducedMotion } from "motion/react";
import { Fingerprint } from "lucide-react";
import {
  AnimatedNumber,
  DrawnCheck,
  LinkArc,
  NumberCard,
  NumberChip,
  type LinkArcState,
} from "@/components/brand";
import { useSite } from "@/i18n";
import { DEMO_NUMBER } from "@/lib/demo";
import { enter, listEntry, pathEase, settle, textSwap } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { Choice } from "@/pages/choice";
import { ReplayButton, Stage, useSequence, WalletPill } from "@/pages/figure-kit";
import { MONEY_FORMAT, formatMoney } from "@/state/money";

/**
 * Beside the step text (from 768 px) the four stages are the same height: a strut 330 px
 * tall and no wide stands in each, so the shortest figure asks for as much room as the
 * tallest. A figure that needs more still gets it.
 */
const LEVEL = "md:before:h-[330px] md:before:w-0 md:before:shrink-0 md:before:content-['']";

/** The clay dot on the edge of the number card, where the thread leaves it. */
function CardDot({ anchor, off }: { anchor: Ref<HTMLSpanElement>; off: boolean }) {
  return (
    <span
      ref={anchor}
      aria-hidden
      className={cn(
        "absolute bottom-0 left-9 size-3 translate-y-1/2 rounded-full ring-[3px] ring-card transition-colors duration-300",
        off ? "bg-muted-foreground/50" : "bg-number",
      )}
    />
  );
}

/** 1. Start with a wallet: a touch, and the wallet is there. */
export function WalletFigure() {
  const copy = useSite().howItWorks.figures;
  // 0 waiting · 1 the touch · 2 the wallet is there
  const s = useSequence([500, 1250]);
  const reduce = useReducedMotion();
  const touched = s.phase >= 1;
  const ready = s.phase >= 2;
  return (
    <Stage ref={s.ref} className={LEVEL}>
      <div
        key={s.run}
        aria-hidden
        className="flex w-full max-w-[264px] flex-col items-center rounded-[28px] bg-card px-6 pt-6 pb-7 shadow-lift sm:max-w-[300px]"
      >
        <p className="text-[17px] leading-6 font-semibold">{copy.makeWallet}</p>
        <span
          className={cn(
            "relative mt-7 grid size-24 place-items-center rounded-full transition-colors duration-300",
            ready ? "bg-wallet-tint text-wallet-ink" : "bg-muted text-foreground",
          )}
        >
          <svg viewBox="0 0 96 96" className="absolute inset-0 size-full -rotate-90" fill="none">
            <m.circle
              cx="48"
              cy="48"
              r="47"
              stroke="var(--wallet)"
              strokeWidth={2}
              initial={reduce ? false : { pathLength: 0, opacity: 0 }}
              animate={{ pathLength: touched ? 1 : 0, opacity: touched ? 1 : 0 }}
              transition={{ pathLength: { duration: 0.6, ease: pathEase }, opacity: enter }}
            />
          </svg>
          {ready ? <DrawnCheck size={36} /> : <Fingerprint className="size-10" strokeWidth={1.4} />}
        </span>
        <div className="relative mt-6 flex h-10 items-center justify-center">
          <AnimatePresence mode="popLayout" initial={false}>
            {ready ? (
              <m.span
                key="ready"
                initial={reduce ? false : { opacity: 0, scale: 0.94 }}
                animate={{ opacity: 1, scale: 1, transition: { scale: settle, opacity: enter } }}
              >
                <WalletPill label={copy.yourWallet} state="linked" />
              </m.span>
            ) : (
              <m.span
                key="touch"
                {...textSwap}
                className="text-[15px] leading-5 whitespace-nowrap text-muted-foreground"
              >
                {copy.touch}
              </m.span>
            )}
          </AnimatePresence>
        </div>
      </div>
      <ReplayButton label={copy.replay} onClick={s.replay} />
    </Stage>
  );
}

/** 2. Get a number: the card fills in and the thread reaches the wallet. */
export function NumberFigure() {
  const copy = useSite().howItWorks.figures;
  // 0 empty card · 1 number arrives · 2 thread draws · 3 linked (as the bead lands, 800 ms on)
  const s = useSequence([350, 1150, 1950]);
  const number = useRef<HTMLSpanElement>(null);
  const wallet = useRef<HTMLSpanElement>(null);
  const arc: LinkArcState = s.phase < 2 ? "idle" : s.phase === 2 ? "linking" : "linked";
  return (
    <Stage ref={s.ref} className={LEVEL}>
      <div key={s.run} className="relative w-full max-w-[420px]">
        <LinkArc fromRef={number} toRef={wallet} state={arc} lift={-64} />
        <div className="relative">
          <NumberCard
            e164={s.phase >= 1 ? DEMO_NUMBER : null}
            state={s.phase >= 1 ? "owned" : "placeholder"}
          />
          <CardDot anchor={number} off={false} />
        </div>
        <div className="mt-14 flex justify-end">
          <WalletPill
            ref={wallet}
            label={copy.yourWallet}
            state={s.phase >= 3 ? "linked" : "waiting"}
          />
        </div>
      </div>
      <ReplayButton label={copy.replay} onClick={s.replay} />
    </Stage>
  );
}

/** 3. Get paid: money travels along the thread and the received total rolls up. */
export function PaidFigure() {
  const copy = useSite().howItWorks.figures;
  // 0 waiting · 1 money travels · 2 arrived (as the bead lands, 800 ms on)
  const s = useSequence([400, 1200]);
  const fromRef = useRef<HTMLSpanElement>(null);
  const toRef = useRef<HTMLSpanElement>(null);
  const arc: LinkArcState = s.phase === 0 ? "idle" : s.phase === 1 ? "linking" : "linked";
  const arrived = s.phase >= 2;
  return (
    <Stage ref={s.ref} className={LEVEL}>
      <div key={s.run} className="relative flex w-full max-w-[420px] flex-col gap-12">
        <LinkArc fromRef={fromRef} toRef={toRef} state={arc} lift={-40} />
        <div className="relative self-start">
          <NumberChip e164={DEMO_NUMBER} />
          {/* The thread leaves from under the number... */}
          <span
            ref={fromRef}
            aria-hidden
            className="absolute bottom-0 left-6 size-3 translate-y-1/2 rounded-full bg-number ring-[3px] ring-muted"
          />
        </div>
        <div className="relative self-end rounded-[20px] bg-card p-5 shadow-lift sm:w-[280px]">
          {/* ...and enters the wallet card beside "Your wallet". */}
          <span
            ref={toRef}
            aria-hidden
            className={cn(
              "absolute top-[40px] left-0 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-[3px] ring-card transition-colors duration-300",
              // Opaque while it waits, so the thread's end never shows through it.
              arrived
                ? "bg-wallet"
                : "bg-[color-mix(in_srgb,var(--muted-foreground)_40%,var(--card))]",
            )}
          />
          <WalletPill label={copy.yourWallet} state={arrived ? "linked" : "waiting"} />
          <p className="mt-5 text-[13px] leading-[18px] font-medium text-muted-foreground">
            {copy.received}
          </p>
          <AnimatedNumber
            value={arrived ? 25 : 0}
            format={MONEY_FORMAT.USDC}
            className="font-mono text-[40px] leading-[44px] font-medium tracking-[-0.02em]"
          />
          <ul className="mt-3 min-h-11 border-t border-dashed border-border pt-3">
            <AnimatePresence initial={false}>
              {arrived && (
                <m.li
                  key="row"
                  {...listEntry}
                  className="flex items-center justify-between font-mono text-sm leading-5 nums"
                >
                  <span className="text-wallet-ink">+{formatMoney(25, "USDC")}</span>
                  <span className="font-sans text-muted-foreground">{copy.justNow}</span>
                </m.li>
              )}
            </AnimatePresence>
          </ul>
        </div>
      </div>
      <ReplayButton label={copy.replay} onClick={s.replay} />
    </Stage>
  );
}

type Act = "change" | "off";

/** 4. Change wallets, or turn it off: the visitor chooses, and the thread answers. */
export function ChangeFigure() {
  const copy = useSite().howItWorks.figures;
  const [act, setAct] = useState<Act | null>(null);
  const [firstArc, setFirstArc] = useState<LinkArcState>("linked");
  const [nextArc, setNextArc] = useState<LinkArcState>("idle");
  const number = useRef<HTMLSpanElement>(null);
  const first = useRef<HTMLSpanElement>(null);
  const next = useRef<HTMLSpanElement>(null);

  const choose = (wanted: Act) => {
    setAct(wanted);
    setFirstArc((arc) => (arc === "idle" ? arc : "cut"));
    setNextArc((arc) => (wanted === "change" ? "linking" : arc === "idle" ? arc : "cut"));
  };

  let result: ReactNode = null;
  if (act) result = act === "change" ? copy.moved : copy.unlinked;

  return (
    <Stage className={LEVEL}>
      <div className="flex w-full max-w-[420px] flex-col">
        <div className="relative">
          <LinkArc fromRef={number} toRef={first} state={firstArc} lift={-36} />
          <LinkArc
            fromRef={number}
            toRef={next}
            state={nextArc}
            lift={-36}
            onDone={() => setNextArc((arc) => (arc === "linking" ? "linked" : arc))}
          />
          <div className="relative">
            <NumberCard e164={DEMO_NUMBER} state={act === "off" ? "revoked" : "owned"} />
            <CardDot anchor={number} off={act === "off"} />
          </div>
          {/* On the narrowest phones the second one goes under the first. */}
          <div className="relative mt-12 flex flex-wrap items-center justify-between gap-x-2 gap-y-3">
            <WalletPill
              ref={first}
              label={copy.firstWallet}
              state={act ? "off" : "linked"}
              className="max-sm:h-9 max-sm:text-[13px]"
            />
            <WalletPill
              ref={next}
              label={copy.newWallet}
              state={act === "change" ? "linked" : nextArc === "idle" ? "empty" : "off"}
              className="ml-auto max-sm:h-9 max-sm:text-[13px]"
            />
          </div>
        </div>

        <Choice<Act>
          label={copy.choose}
          options={[
            { id: "change", label: copy.change },
            { id: "off", label: copy.off },
          ]}
          value={act}
          onChange={choose}
          className="mt-8 w-full *:flex-1"
        />
        <p
          aria-live="polite"
          className="mt-3 min-h-5 text-center text-[14px] leading-5 text-pretty text-muted-foreground"
        >
          {result}
        </p>
      </div>
    </Stage>
  );
}
