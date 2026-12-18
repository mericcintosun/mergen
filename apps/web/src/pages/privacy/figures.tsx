/**
 * The /privacy figures: two index cards (what is kept, what is never kept)
 * and a small browser tab that can be closed and opened again. Drawn in code; pictures only.
 */
import { useRef, useState } from "react";
import { AnimatePresence, m, useInView, useReducedMotion } from "motion/react";
import { Fingerprint, Lock, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSite } from "@/i18n";
import { easeOut, enter, exit, press, settle } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { IndexCard, WalletPill } from "@/pages/figure-kit";

/** What Mergen keeps: the number and the wallet it pays, joined by the thread. */
export function KeptCard() {
  const { privacy } = useSite();
  const { card } = privacy.keeps;
  return (
    <IndexCard ruled tab={card.label}>
      <ul className="relative flex flex-col gap-0">
        {/* The thread from the number down to the wallet it pays. */}
        <span
          aria-hidden
          className="absolute top-[20px] left-[4.25px] h-4 w-[1.5px] rounded-full bg-foreground/25"
        />
        <li className="flex h-7 items-center gap-3 text-base leading-6">
          <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-number" />
          {card.number}
        </li>
        <li className="flex h-7 items-center gap-3 text-base leading-6">
          <span aria-hidden className="size-2.5 shrink-0 rounded-[3px] bg-wallet" />
          {card.wallet}
        </li>
      </ul>
    </IndexCard>
  );
}

/** What Mergen never keeps: each line is struck through once the card is in view. */
export function NeverCard() {
  const { privacy } = useSite();
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.7 });
  const reduce = useReducedMotion();
  const struck = reduce || inView;
  return (
    <div ref={ref}>
      <IndexCard ruled tab={privacy.never.card.label} tone="muted">
        <ul className="flex flex-col">
          {privacy.never.card.items.map((item, i) => (
            <li
              key={item}
              className="flex h-7 items-center text-base leading-6 text-muted-foreground"
            >
              <span className="relative">
                {item}
                <m.span
                  aria-hidden
                  className="absolute inset-x-[-2px] top-1/2 h-[1.5px] origin-left rounded-full bg-foreground/70"
                  initial={reduce ? false : { scaleX: 0 }}
                  animate={{ scaleX: struck ? 1 : 0 }}
                  transition={{ duration: 0.28, delay: 0.15 + i * 0.12, ease: easeOut }}
                />
              </span>
            </li>
          ))}
        </ul>
      </IndexCard>
    </div>
  );
}

/**
 * A browser tab with the person's wallet in it. Closing it (a real button) shows what happens
 * when they close their own: the wallet is locked, and opening it again brings it back.
 */
export function DeviceFigure() {
  const { privacy } = useSite();
  const f = privacy.device.figure;
  const [closed, setClosed] = useState(false);
  return (
    <div className="w-full max-w-[420px] rounded-[20px] bg-card shadow-lift">
      <div className="flex h-12 items-end gap-2 rounded-t-[20px] border-b border-border bg-muted/60 px-3">
        <div
          className={cn(
            "flex h-9 min-w-0 items-center gap-2 rounded-t-[10px] pr-1.5 pl-3 text-[13px] leading-[18px] font-medium transition-colors duration-200",
            closed
              ? "border border-b-0 border-dashed border-input/60 pr-3 text-muted-foreground"
              : "bg-card text-foreground",
          )}
        >
          <span className="truncate">{closed ? f.closed : f.tab}</span>
          {!closed && (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={f.close}
              onClick={() => setClosed(true)}
              className="rounded-full text-muted-foreground hover:text-foreground"
              asChild
            >
              <m.button whileTap={{ scale: 0.9 }} transition={press}>
                <X aria-hidden />
              </m.button>
            </Button>
          )}
        </div>
      </div>
      <div className="relative flex h-[168px] items-center justify-center rounded-b-[20px] px-6">
        <AnimatePresence mode="popLayout" initial={false}>
          {closed ? (
            <m.div
              key="closed"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: enter }}
              exit={{ opacity: 0, transition: exit }}
              className="flex flex-col items-center gap-3 text-center"
            >
              <p className="flex items-center gap-2 text-[15px] leading-[22px] text-muted-foreground">
                <Lock aria-hidden className="size-4" strokeWidth={1.75} />
                {f.locked}
              </p>
              <Button
                type="button"
                variant="outline"
                onClick={() => setClosed(false)}
                className="h-10 rounded-xl px-4"
              >
                <Fingerprint aria-hidden className="size-4" strokeWidth={1.75} />
                {f.reopen}
              </Button>
            </m.div>
          ) : (
            <m.div
              key="wallet"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1, transition: settle }}
              exit={{ opacity: 0, scale: 0.9, filter: "blur(2px)", transition: exit }}
            >
              <WalletPill label={f.wallet} state="linked" />
            </m.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
