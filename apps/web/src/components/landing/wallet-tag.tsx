import type { ReactNode, Ref } from "react";
import { AnimatePresence, m } from "motion/react";
import { DrawnCheck } from "@/components/mergen";
import { enter, exit } from "@/lib/motion";
import { cn } from "@/lib/utils";

export interface WalletTagProps {
  label: ReactNode;
  /** empty: a dashed slot; linked: pine with a check; off: greyed out. */
  state: "empty" | "linked" | "off";
  ref?: Ref<HTMLSpanElement>;
  className?: string;
}

/**
 * A wallet as a pine tag, without any address text. The landing page uses it
 * where the app shows its wallet chip, so the picture stays simple.
 */
export function WalletTag({ label, state, ref, className }: WalletTagProps) {
  return (
    <span
      ref={ref}
      data-state={state}
      className={cn(
        "relative inline-flex h-8 items-center gap-2 rounded-full pr-3 pl-1.5 text-[13px] leading-[18px] font-medium whitespace-nowrap transition-colors duration-300",
        state === "linked" && "bg-wallet-tint text-wallet-ink",
        state === "off" && "bg-muted text-muted-foreground",
        state === "empty" &&
          "bg-transparent text-muted-foreground outline-[1.5px] -outline-offset-[1.5px] outline-foreground/20 outline-dashed",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "grid size-5 place-items-center rounded-full transition-colors duration-300",
          state === "linked" ? "bg-wallet" : "bg-foreground/10",
        )}
      >
        <span
          className={cn(
            "size-2 rounded-[3px] transition-colors duration-300",
            state === "linked" ? "bg-wallet-tint" : "bg-card",
          )}
        />
      </span>
      <span>{label}</span>
      <AnimatePresence initial={false}>
        {state === "linked" && (
          <m.span
            key="check"
            className="-mr-0.5 inline-flex"
            initial={{ opacity: 0, width: 0 }}
            animate={{ opacity: 1, width: "auto", transition: enter }}
            exit={{ opacity: 0, width: 0, transition: exit }}
          >
            <DrawnCheck size={14} delay={0.1} />
          </m.span>
        )}
      </AnimatePresence>
    </span>
  );
}
