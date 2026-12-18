/**
 * "Change wallets. Keep your number." The number card stays where it is, and one press moves
 * the thread from the first wallet to the new one. The next payment arrives there.
 *
 * A drawing made of the product's own parts: it calls no network and the number is made up.
 */
import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { AnimatePresence, m, useReducedMotion } from "motion/react";
import { LinkArc, NumberCard, type LinkArcState } from "@/components/brand";
import { Container, Section, SectionHeading } from "@/components/site";
import { Button } from "@/components/ui/button";
import { useSite } from "@/i18n";
import { DEMO_AMOUNT, DEMO_NUMBER } from "@/lib/demo";
import { enter, exit, morph, textSwap } from "@/lib/motion";
import { useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";
import { panel } from "@/pages/figure-kit";
import { formatMoney } from "@/state/money";

const TITLE_ID = "wallets-title";
/** After the press: the old thread is cut, then the new one is drawn, then money arrives. */
const DRAW_AFTER_MS = 260;
const PAID_AFTER_MS = 420;

type WalletState = "on" | "left" | "empty";

/** A wallet as a strip of card stock: pine while the number leads to it, grey once it does not. */
function WalletRow({
  label,
  state,
  anchor,
  children,
}: {
  label: string;
  state: WalletState;
  anchor: Ref<HTMLSpanElement>;
  children?: ReactNode;
}) {
  return (
    <li
      className={cn(
        "relative flex min-h-[76px] items-center justify-between gap-3 rounded-[20px] px-4 py-3 transition-[background-color,box-shadow] duration-300 sm:px-5",
        state === "empty"
          ? "outline-[1.5px] -outline-offset-[1.5px] outline-foreground/20 outline-dashed"
          : "bg-card shadow-card",
      )}
    >
      <span className="flex min-w-0 items-center gap-3">
        <span
          aria-hidden
          className={cn(
            "grid size-9 shrink-0 place-items-center rounded-[10px] transition-colors duration-300",
            state === "on" ? "bg-wallet" : "bg-foreground/10",
          )}
        >
          <span
            className={cn(
              "size-3 rounded-[4px] transition-colors duration-300",
              state === "on" ? "bg-wallet-tint" : "bg-card",
            )}
          />
        </span>
        <span
          className={cn(
            "text-[15px] leading-5 font-medium transition-colors duration-300",
            state === "on" ? "text-foreground" : "text-muted-foreground",
          )}
        >
          {label}
        </span>
      </span>
      {children}
      {/* Where the thread ends: just under the near edge of the strip. */}
      <span
        ref={anchor}
        aria-hidden
        className="absolute top-1/2 right-2 block size-0 lg:right-auto lg:left-2"
      />
    </li>
  );
}

function Payment({ when, muted }: { when: string; muted: boolean }) {
  const copy = useSite().landing.wallets.figure;
  return (
    <span className="flex shrink-0 flex-col items-end">
      <span className="text-xs leading-4 whitespace-nowrap text-muted-foreground">
        <span className="max-sm:hidden">{copy.received}, </span>
        {when}
      </span>
      <span
        className={cn(
          "font-mono text-lg leading-6 font-medium whitespace-nowrap transition-colors duration-300 nums",
          muted ? "text-muted-foreground" : "text-wallet-ink",
        )}
      >
        +{formatMoney(DEMO_AMOUNT, "USDC")}
      </span>
    </span>
  );
}

function MoveFigure() {
  const copy = useSite().landing.wallets.figure;
  const reduce = useReducedMotion();
  // Side by side on a wide screen: one thread bows up, the other down. Stacked: both bow right.
  const wide = useMediaQuery("(min-width: 1024px)");
  const number = useRef<HTMLSpanElement>(null);
  const first = useRef<HTMLSpanElement>(null);
  const next = useRef<HTMLSpanElement>(null);

  const [moved, setMoved] = useState(false);
  const [firstArc, setFirstArc] = useState<LinkArcState>("linked");
  const [nextArc, setNextArc] = useState<LinkArcState>("idle");
  const [paid, setPaid] = useState(false);
  const shown = useRef(moved);

  useEffect(() => {
    // The first drawing, and React's second run of it in development, stay as they are.
    if (shown.current === moved) return;
    shown.current = moved;
    const from = moved ? setFirstArc : setNextArc;
    const to = moved ? setNextArc : setFirstArc;
    from("cut");
    setPaid(false);
    const draw = window.setTimeout(() => to("linking"), reduce ? 0 : DRAW_AFTER_MS);
    return () => window.clearTimeout(draw);
  }, [moved, reduce]);

  // The new wallet is paid once the thread has reached it.
  const reached = moved && nextArc === "linked";
  useEffect(() => {
    if (!reached) return;
    const arrive = window.setTimeout(() => setPaid(true), reduce ? 0 : PAID_AFTER_MS);
    return () => window.clearTimeout(arrive);
  }, [reached, reduce]);

  return (
    <div className={cn(panel, "p-4 sm:p-8 lg:p-12")}>
      <p className="text-xs leading-4 font-medium text-muted-foreground">{copy.label}</p>
      <div className="relative mt-5 grid gap-10 pr-12 sm:pr-16 lg:mt-2 lg:grid-cols-2 lg:items-center lg:gap-44 lg:pr-0">
        <LinkArc
          fromRef={number}
          toRef={first}
          state={firstArc}
          lift={wide ? 30 : 34}
          onDone={() => setFirstArc((arc) => (arc === "linking" ? "linked" : arc))}
        />
        <LinkArc
          fromRef={number}
          toRef={next}
          state={nextArc}
          lift={wide ? -84 : 56}
          onDone={() => setNextArc((arc) => (arc === "linking" ? "linked" : arc))}
        />
        <div className="relative">
          <NumberCard e164={DEMO_NUMBER} state="owned" />
          <span
            ref={number}
            aria-hidden
            className="absolute top-[calc(50%+11px)] right-0 block size-0"
          />
        </div>
        <ul className="relative flex flex-col gap-4 lg:gap-6">
          <WalletRow label={copy.first} state={moved ? "left" : "on"} anchor={first}>
            <Payment when={copy.lastMonth} muted={moved} />
          </WalletRow>
          <WalletRow label={copy.next} state={moved ? "on" : "empty"} anchor={next}>
            <AnimatePresence initial={false}>
              {paid && (
                <m.span
                  key="paid"
                  initial={{ opacity: 0, x: 8 }}
                  animate={{ opacity: 1, x: 0, transition: { x: morph, opacity: enter } }}
                  exit={{ opacity: 0, transition: exit }}
                >
                  <Payment when={copy.justNow} muted={false} />
                </m.span>
              )}
            </AnimatePresence>
          </WalletRow>
        </ul>
      </div>

      <div className="mt-8 flex flex-col gap-4 border-t border-foreground/10 pt-5 sm:flex-row sm:items-center sm:justify-between lg:mt-10">
        <p aria-live="polite" className="relative min-h-6 text-[15px] leading-6 text-pretty">
          <AnimatePresence mode="popLayout" initial={false}>
            <m.span key={String(moved)} className="block" {...textSwap}>
              {moved ? copy.after : copy.before}
            </m.span>
          </AnimatePresence>
        </p>
        <Button
          type="button"
          variant="outline"
          onClick={() => setMoved((was) => !was)}
          className="h-11 shrink-0 rounded-xl bg-card px-5 text-[15px] font-medium max-sm:w-full dark:bg-card"
        >
          {moved ? copy.back : copy.change}
        </Button>
      </div>
    </div>
  );
}

export function ChangeWallets() {
  const copy = useSite().landing.wallets;
  return (
    <Section aria-labelledby={TITLE_ID}>
      <Container>
        <div className="grid gap-4 md:grid-cols-12 md:items-end md:gap-6">
          <SectionHeading id={TITLE_ID} title={copy.title} className="md:col-span-6" />
          <p className="max-w-[42ch] text-lg leading-7 text-pretty text-muted-foreground md:col-span-5 md:col-start-8">
            {copy.lead} {copy.note}
          </p>
        </div>
        <div className="mt-10 md:mt-14">
          <MoveFigure />
        </div>
      </Container>
    </Section>
  );
}
