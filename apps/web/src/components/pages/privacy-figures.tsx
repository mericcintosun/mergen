/**
 * The /privacy figures: two index cards (what is kept, what is never kept)
 * and a small browser tab you can close. Drawn in code; pictures only.
 */
import { useRef, useState, type ReactNode } from "react";
import { AnimatePresence, m, useInView, useReducedMotion } from "motion/react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { privacy } from "@/content/privacy";
import { easeOut, enter, exit, press, settle } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { WalletPill } from "./figure-kit";

/** Card stock with an index tab on its top edge, like the number card. */
function IndexCard({
  tab,
  tone = "ink",
  children,
  className,
}: {
  tab: string;
  tone?: "ink" | "muted";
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
      <div className="index-rules rounded-[20px] px-6 py-5">{children}</div>
    </div>
  );
}

/** What Mergen keeps: the number and the wallet it pays, joined by the thread. */
export function KeptCard() {
  const [numberItem, walletItem] = privacy.keeps.card.items;
  return (
    <IndexCard tab={privacy.keeps.card.label}>
      <ul className="relative flex flex-col gap-0">
        {/* The thread from the number down to the wallet it pays. */}
        <span
          aria-hidden
          className="absolute top-[20px] left-[4.25px] h-4 w-[1.5px] rounded-full bg-foreground/25"
        />
        <li className="flex h-7 items-center gap-3 text-base leading-6">
          <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-number" />
          {numberItem}
        </li>
        <li className="flex h-7 items-center gap-3 text-base leading-6">
          <span aria-hidden className="size-2.5 shrink-0 rounded-[3px] bg-wallet" />
          {walletItem}
        </li>
      </ul>
    </IndexCard>
  );
}

/** What Mergen never keeps: each line is struck through once the card is in view. */
export function NeverCard() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.7 });
  const reduce = useReducedMotion();
  const struck = reduce || inView;
  return (
    <div ref={ref}>
      <IndexCard tab={privacy.never.card.label} tone="muted">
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
 * A browser tab holding the demo wallet. Closing it (a real button) shows
 * what happens when the visitor closes their own tab: the wallet is gone.
 */
export function DeviceFigure() {
  const f = privacy.device.figure;
  const [closed, setClosed] = useState(false);
  return (
    <div className="w-full max-w-[420px] rounded-[20px] bg-card shadow-lift">
      <div className="flex h-12 items-end gap-2 rounded-t-[20px] border-b border-border bg-muted/60 px-3">
        <div
          className={cn(
            "flex h-9 min-w-0 items-center gap-2 rounded-t-[10px] pr-1.5 pl-3 text-[13px] leading-[18px] font-medium transition-colors duration-200",
            closed
              ? "border border-b-0 border-dashed border-input/60 text-muted-foreground"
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
              <p className="text-[15px] leading-[22px] text-muted-foreground">{f.gone}</p>
              <Button type="button" variant="outline" size="sm" onClick={() => setClosed(false)}>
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
              <WalletPill label={f.wallet} state="waiting" />
            </m.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
