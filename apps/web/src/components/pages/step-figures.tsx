/**
 * The four /how-it-works figures, drawn in code from the product's own
 * pieces: the number card, the arc, the wallet, the hold-to-send button and
 * the unlink slider. Each plays once when it scrolls into view and can be
 * replayed. They are pictures: nothing here calls the network, and the
 * number is a made-up demo number.
 */
import { useRef } from "react";
import { AnimatePresence, m } from "motion/react";
import { ChevronsRight } from "lucide-react";
import {
  AnimatedNumber,
  DrawnCheck,
  LinkArc,
  NumberCard,
  NumberChip,
  type LinkArcState,
  type NumberCardState,
} from "@/components/mergen";
import { howItWorks } from "@/content/how-it-works";
import { easeOut, listEntry, morph, textSwap } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { ReplayButton, Stage, useSequence, WalletPill, type WalletPillState } from "./figure-kit";
import { MONEY_FORMAT, formatMoney } from "@/state/money";

/** A made-up number from the demo range (+44 7700 900 000 to 999). */
const DEMO_NUMBER = "+447700900215";
const DEMO_DIGITS = "7700900215";
const copy = howItWorks.figures;

/**
 * Beside the step text (from 768 px) the four stages are the same height: a strut 330 px
 * tall and no wide stands in each, so the shortest figure asks for as much room as the
 * tallest (314 px). A figure that needs more still gets it.
 */
const LEVEL = "md:before:h-[330px] md:before:w-0 md:before:shrink-0 md:before:content-['']";

/** The number card joined to the wallet by a thread. Shared by "Take a number" and "Turn it off". */
function LinkedPair({
  e164,
  card,
  arc,
  wallet,
}: {
  e164: string | null;
  card: NumberCardState;
  arc: LinkArcState;
  wallet: WalletPillState;
}) {
  const dotRef = useRef<HTMLSpanElement>(null);
  const walletRef = useRef<HTMLSpanElement>(null);
  return (
    <div className="relative w-full max-w-[420px]">
      <LinkArc fromRef={dotRef} toRef={walletRef} state={arc} lift={-64} />
      <div className="relative">
        <NumberCard e164={e164} state={card} />
        <span
          ref={dotRef}
          aria-hidden
          className={cn(
            "absolute bottom-0 left-9 size-3 translate-y-1/2 rounded-full ring-[3px] ring-card transition-colors duration-300",
            card === "revoked" ? "bg-muted-foreground/50" : "bg-number",
          )}
        />
      </div>
      <div className="mt-14 flex justify-end">
        <WalletPill ref={walletRef} label={copy.yourWallet} state={wallet} />
      </div>
    </div>
  );
}

/** 1. Take a number: the card fills in and the thread reaches the wallet. */
export function TakeFigure() {
  // 0 empty card · 1 number arrives · 2 thread draws · 3 linked (as the bead lands, 800 ms on)
  const s = useSequence([350, 1150, 1950]);
  const arc: LinkArcState = s.phase < 2 ? "idle" : s.phase === 2 ? "linking" : "linked";
  return (
    <Stage ref={s.ref} className={LEVEL}>
      <LinkedPair
        key={s.run}
        e164={s.phase >= 1 ? DEMO_NUMBER : null}
        card={s.phase >= 1 ? "owned" : "placeholder"}
        arc={arc}
        wallet={s.phase >= 3 ? "linked" : "waiting"}
      />
      <ReplayButton label={copy.replay} onClick={s.replay} />
    </Stage>
  );
}

/** 2. Get paid: money travels along the thread and the received total rolls up. */
export function PaidFigure() {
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
            value={arrived ? 1 : 0}
            locale="en"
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
                  <span className="text-wallet-ink">+{formatMoney(1, "USDC")}</span>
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

/** Digits typed so far, grouped as a UK mobile reads (7700 900 215). */
function grouped(typed: string): string {
  return [typed.slice(0, 4), typed.slice(4, 7), typed.slice(7)].filter(Boolean).join(" ");
}

const TYPE_START = 300;
const TYPE_STEP = 95;
const typeDelays = Array.from({ length: DEMO_DIGITS.length }, (_, i) => TYPE_START + i * TYPE_STEP);
const typedEnd = TYPE_START + (DEMO_DIGITS.length - 1) * TYPE_STEP;
// after typing: found · holding · sent
const PAY_DELAYS = [...typeDelays, typedEnd + 250, typedEnd + 1000, typedEnd + 1850];
const HOLD_MS = 800;

/** 3. Pay someone: type a number, it is found, hold to send. */
export function PayFigure() {
  const s = useSequence(PAY_DELAYS);
  const n = DEMO_DIGITS.length;
  const typed = DEMO_DIGITS.slice(0, Math.min(s.phase, n));
  const found = s.phase >= n + 1;
  const holding = s.phase >= n + 2;
  const sent = s.phase >= n + 3;
  const typing = s.started && s.phase < n;

  return (
    <Stage ref={s.ref} className={LEVEL}>
      <div
        key={s.run}
        aria-hidden
        className="w-full max-w-[340px] rounded-[28px] bg-card p-5 shadow-lift sm:p-6"
      >
        <p className="text-[17px] leading-6 font-semibold">{copy.send}</p>

        <div className="mt-4 rounded-xl bg-muted/70 px-3.5 py-2.5">
          <p className="text-xs leading-4 font-medium text-muted-foreground">{copy.to}</p>
          <p className="mt-0.5 flex h-6 items-center font-mono text-[17px] leading-6 font-medium whitespace-nowrap text-number-ink nums">
            <span className="mr-[0.5ch] text-muted-foreground">+44</span>
            {grouped(typed)}
            {typing && <span className="ml-px h-5 w-[1.5px] bg-foreground" />}
          </p>
        </div>

        <div className="mt-2 h-6">
          <AnimatePresence initial={false}>
            {found && (
              <m.p
                {...textSwap}
                className="flex items-center gap-1.5 text-[13px] leading-6 font-medium text-wallet-ink"
              >
                <DrawnCheck size={14} />
                {copy.linked}
              </m.p>
            )}
          </AnimatePresence>
        </div>

        <div className="mt-2 flex items-baseline justify-between border-t border-dashed border-border pt-3">
          <span className="text-[13px] leading-[18px] font-medium text-muted-foreground">
            {copy.amount}
          </span>
          <span className="font-mono text-[17px] leading-6 font-medium nums">
            {formatMoney(1, "USDC")}
          </span>
        </div>

        <div
          // Drawn faded, like the real button, until the number is found.
          aria-disabled={found ? undefined : true}
          className={cn(
            "relative mt-5 flex h-12 items-center justify-center overflow-hidden rounded-xl text-[15px] font-medium transition-opacity duration-200",
            sent ? "bg-wallet-tint text-wallet-ink" : "bg-primary text-primary-foreground",
            !found && "opacity-40",
          )}
        >
          {!sent && (
            <m.span
              className="absolute inset-0 bg-wallet"
              initial={{ clipPath: "inset(0 100% 0 0)" }}
              animate={{ clipPath: holding ? "inset(0 0% 0 0)" : "inset(0 100% 0 0)" }}
              transition={{ duration: holding ? HOLD_MS / 1000 : 0.2, ease: "linear" }}
            />
          )}
          <AnimatePresence mode="popLayout" initial={false}>
            {sent ? (
              <m.span key="sent" {...textSwap} className="relative flex items-center gap-1.5">
                <DrawnCheck size={16} />
                {copy.sent}
              </m.span>
            ) : (
              <m.span key="hold" {...textSwap} className="relative text-primary-foreground">
                {copy.holdToSend}
              </m.span>
            )}
          </AnimatePresence>
        </div>
      </div>
      <ReplayButton label={copy.replay} onClick={s.replay} />
    </Stage>
  );
}

const HANDLE = 40;

/** 4. Turn it off: the slider unlinks, the card greys and the thread is cut. */
export function OffFigure() {
  // 0 linked · 1 handle slides · 2 unlinked
  const s = useSequence([500, 1150]);
  const sliding = s.phase >= 1;
  const off = s.phase >= 2;
  return (
    <Stage ref={s.ref} className={LEVEL}>
      <div key={s.run} className="flex w-full max-w-[420px] flex-col">
        <LinkedPair
          e164={DEMO_NUMBER}
          card={off ? "revoked" : "owned"}
          arc={off ? "cut" : "linked"}
          wallet={off ? "off" : "linked"}
        />

        <div className="mt-8 h-12" aria-hidden>
          <AnimatePresence mode="popLayout" initial={false}>
            {off ? (
              <m.p
                key="done"
                {...textSwap}
                className="flex h-12 items-center text-[15px] leading-[22px] font-medium text-pretty"
              >
                {copy.unlinked}
              </m.p>
            ) : (
              <m.div
                key="slider"
                {...textSwap}
                className="relative h-12 overflow-hidden rounded-full bg-card p-1 shadow-card"
              >
                <m.span
                  className="absolute inset-y-0 left-0 rounded-full bg-destructive/12"
                  initial={{ width: HANDLE + 8 }}
                  animate={{ width: sliding ? "100%" : HANDLE + 8 }}
                  transition={{ duration: 0.55, ease: easeOut }}
                />
                <span className="absolute inset-0 flex items-center justify-center text-sm font-medium text-muted-foreground">
                  {copy.slideToUnlink}
                </span>
                <m.span
                  className="relative flex h-10 w-10 items-center justify-center rounded-full bg-destructive text-white shadow-key"
                  initial={{ left: 0 }}
                  animate={{ left: sliding ? `calc(100% - ${HANDLE}px)` : 0 }}
                  transition={sliding ? { duration: 0.55, ease: easeOut } : morph}
                >
                  <ChevronsRight className="size-4" />
                </m.span>
              </m.div>
            )}
          </AnimatePresence>
        </div>
      </div>
      <ReplayButton label={copy.replay} onClick={s.replay} />
    </Stage>
  );
}
