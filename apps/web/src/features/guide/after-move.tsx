/**
 * The two payments after a change of wallets, and what came of them (state/effects/after-move.ts).
 * They stand under each other from the start, each by whom it is for, so that the difference is
 * what the eye catches: the one for the old wallet is stopped, the one for the number arrives.
 *
 * Before they go out the words over them say what should happen. A payment that is stopped looks
 * like one that went wrong to somebody who has not been told. Once it has been stopped they say why.
 */
import { useTranslation } from "react-i18next";
import { AnimatePresence, m } from "motion/react";
import { ArrowUpRight, Ban, X } from "lucide-react";
import { DrawnCheck, Spinner } from "@/components/brand";
import { textSwap } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { DEFAULT_AMOUNT, type AfterMove, type Trial } from "@/state/machine";
import { formatMoney } from "@/state/money";
import { useMergen } from "@/state/store";

export function AfterMovePayments({ className }: { className?: string }) {
  const { t } = useTranslation();
  const { state } = useMergen();
  const { afterMove } = state.guide;
  if (!afterMove) return null;
  const { old, fresh } = afterMove;
  const stopped = old?.status === "stopped";
  const words = !old ? "onlyNew" : stopped ? "why" : "lead";
  return (
    <div className={cn("flex flex-col gap-2.5", className)}>
      <p
        aria-live="polite"
        className={cn(
          "text-[14px] leading-5 text-pretty text-muted-foreground",
          stopped && "text-foreground",
        )}
      >
        {t(`guide.afterMove.${words}`, { money: theAmount() })}
      </p>
      <ul className="overflow-hidden rounded-[14px] border border-border" aria-live="polite">
        {old && <Row which="old" trial={old} />}
        <Row which="fresh" trial={fresh} />
      </ul>
    </div>
  );
}

/** One dollar, as it is written in the person's language. */
export const theAmount = (): string => formatMoney(DEFAULT_AMOUNT, "USDC");

function Row({ which, trial: { status, href } }: { which: keyof AfterMove; trial: Trial }) {
  const { t } = useTranslation();
  const words = t(
    status === "waiting" ? `guide.afterMove.waiting.${which}` : `guide.afterMove.${status}`,
  );
  return (
    <li
      data-payment={which}
      data-status={status}
      className="flex items-center gap-3 border-b border-border px-3.5 py-2.5 last:border-b-0 lg:flex-wrap lg:gap-y-1"
    >
      <Mark status={status} />
      <div className="min-w-0 flex-1 lg:basis-[calc(100%-2.5rem)] lg:grow-0">
        <p className="text-[14px] leading-5 font-medium text-pretty">
          {t(`guide.afterMove.${which}`, { money: theAmount() })}
        </p>
        <p
          className={cn(
            "text-[13px] leading-[18px] text-pretty text-muted-foreground",
            status === "arrived" && "text-wallet-ink",
            status === "failed" && "text-destructive",
          )}
        >
          <AnimatePresence mode="popLayout" initial={false}>
            <m.span key={words} className="inline-block" {...textSwap}>
              {words}
            </m.span>
          </AnimatePresence>
        </p>
      </div>
      {href && (
        <a
          href={href}
          target="_blank"
          rel="noreferrer noopener"
          aria-label={`${t("tray.receipt.view")}: ${t(`guide.afterMove.${which}`, { money: theAmount() })}`}
          // The margin is for the keyboard: the guide's button lies over the bottom edge. A large
          // screen has room for the words, on a line of their own.
          className="-mr-1.5 grid size-11 shrink-0 scroll-mb-24 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground lg:mr-0 lg:ml-10 lg:flex lg:h-auto lg:w-auto lg:items-center lg:gap-1 lg:rounded-sm lg:text-[13px] lg:leading-[18px] lg:font-medium lg:underline-offset-4 lg:hover:bg-transparent lg:hover:underline"
        >
          <span className="hidden lg:inline">{t("tray.receipt.view")}</span>
          <ArrowUpRight className="size-4 lg:size-3.5" aria-hidden />
        </a>
      )}
    </li>
  );
}

/** Stopped is the right end for the old payment, so it is ink and not the red of a mistake. */
function Mark({ status }: { status: Trial["status"] }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-7 shrink-0 place-items-center rounded-full transition-colors duration-300",
        status === "waiting" && "border-[1.5px] border-dashed border-input/70",
        status === "sending" && "text-muted-foreground",
        status === "stopped" && "bg-foreground text-background",
        status === "arrived" && "bg-wallet-tint text-wallet-ink",
        status === "failed" && "bg-destructive/10 text-destructive",
      )}
    >
      {status === "sending" && <Spinner />}
      {status === "stopped" && <Ban className="size-4" strokeWidth={2.25} />}
      {status === "arrived" && <DrawnCheck size={15} />}
      {status === "failed" && <X className="size-4" strokeWidth={2.25} />}
    </span>
  );
}
