/**
 * The guide: six things worth trying once, each ticked by a real result and never by a press.
 * The next one carries the one primary button of the screen. A phone shows only that one, under
 * a bar with six parts; a large screen has room for the list. It can be hidden for good.
 */
import { useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { m, useReducedMotion } from "motion/react";
import { X } from "lucide-react";
import { DrawnCheck } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { enter } from "@/lib/motion";
import { cn } from "@/lib/utils";
import {
  GUIDE_STEPS,
  claimOf,
  guideNext,
  isChanging,
  isTrying,
  type GuideStep,
} from "@/state/machine";
import { useMergen } from "@/state/store";
import { primaryClass } from "../shared/parts";
import { AfterMovePayments, theAmount } from "./after-move";

/** How long the number shows its new wallet before the page goes on to the two payments. */
const SEE_MOVED_MS = 1_600;

/**
 * Brings the card into view for the two payments after a change of wallets. On a phone the card
 * is under the number, and the payments are at the end of it: whoever pressed the button at the
 * bottom edge would not see that Stellar stops one of them. Where all of it is in view already
 * nothing moves.
 *
 * It happens by itself once, when the wallet has just changed on this screen. Whoever comes back
 * to the screen later, or keeps the number for longer, is looking for something else.
 */
function useInView(owner: string | undefined, toSend: boolean) {
  const card = useRef<HTMLElement>(null);
  const reduce = useReducedMotion();
  const show = useCallback(() => {
    card.current?.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
  }, [reduce]);
  const known = useRef(owner);
  useEffect(() => {
    if (known.current === owner) return;
    known.current = owner;
    if (!toSend) return;
    const from = window.scrollY;
    const id = window.setTimeout(() => {
      // Somebody who has moved the page meanwhile is looking at something.
      if (window.scrollY === from) show();
    }, SEE_MOVED_MS);
    return () => window.clearTimeout(id);
  }, [owner, toSend, show]);
  return { card, show };
}

export interface GuideCardProps {
  onMove?: () => void;
  onTurnOff?: () => void;
  className?: string;
}

export function GuideCard({ onMove, onTurnOff, className }: GuideCardProps) {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const { guide, mine } = state;

  // A number that is off can only be paid. A step that was skipped stays open, and is not the
  // one to do now: it waits for the next number.
  const left = guideNext(state);
  const off = mine.kind === "unlinked" && left !== null;
  const next = off ? (guide.done.blocked ? null : "blocked") : left;
  // What came of the two payments stays on the card until the person goes on.
  const showsPayments = mine.kind === "linked" && (next === "again" || next === "unlink");
  const trying = isTrying(state);
  const toSend = showsPayments && next === "again" && guide.afterMove !== null;
  const { card, show } = useInView(claimOf(mine)?.record.owner, toSend);
  if (guide.hidden) return null;

  const sendBoth = () => {
    actions.sendAfterMove();
    // The person asked for them, so they come into view wherever the page is, and only now: what
    // Stellar answers must not pull back somebody who scrolls on.
    show();
  };
  const done = GUIDE_STEPS.filter((step) => guide.done[step]).length;
  const doIt: Partial<Record<GuideStep, (() => void) | undefined>> = {
    receive: mine.kind === "linked" ? actions.payOwnNumber : undefined,
    move: mine.kind === "linked" ? onMove : undefined,
    again: mine.kind === "linked" ? sendBoth : undefined,
    unlink: mine.kind === "linked" ? onTurnOff : undefined,
    // "Your number is off" has this button itself.
    blocked: undefined,
  };
  const act = next ? doIt[next] : undefined;
  // The first button names an amount: the one Pay starts with, written as on every other screen.
  const money = theAmount();

  return (
    <m.section
      ref={card}
      layout="position"
      transition={enter}
      aria-labelledby="guide-title"
      className={cn("scroll-mb-5 rounded-[20px] bg-card shadow-card", className)}
    >
      <div className="flex items-center gap-3 pt-3 pr-2 pl-5">
        <h2 id="guide-title" className="flex-1 text-[15px] leading-5 font-semibold">
          {t("guide.title")}
        </h2>
        <span className="text-[13px] leading-[18px] text-muted-foreground nums">
          {t("guide.progress", { done, total: GUIDE_STEPS.length })}
        </span>
        <Button
          variant="ghost"
          aria-label={t("guide.hide")}
          onClick={actions.hideGuide}
          className="size-9 rounded-full text-muted-foreground"
        >
          <X className="size-4" aria-hidden />
        </Button>
      </div>
      <div className="flex flex-col gap-3 px-5 pt-1.5 pb-4 lg:hidden">
        <div aria-hidden className="flex gap-1.5">
          {GUIDE_STEPS.map((step) => (
            <span
              key={step}
              className={cn(
                "h-1 flex-1 rounded-full transition-colors duration-300",
                guide.done[step] ? "bg-wallet" : step === next ? "bg-foreground/25" : "bg-muted",
              )}
            />
          ))}
        </div>
        {showsPayments && next === "unlink" && <AfterMovePayments />}
        {next && (
          <p className="text-[17px] leading-6 font-medium" aria-live="polite">
            {t(`guide.steps.${next}`)}
          </p>
        )}
        {showsPayments && next === "again" && <AfterMovePayments className="-mt-1.5" />}
      </div>
      <ol className="hidden flex-col gap-2.5 px-5 pt-1 pb-4 lg:flex" aria-live="polite">
        {GUIDE_STEPS.map((step, i) => {
          const isDone = guide.done[step];
          const isNext = step === next;
          return (
            <li
              key={step}
              aria-current={isNext ? "step" : undefined}
              className={cn(
                "flex flex-wrap items-center gap-x-3 gap-y-2 text-[15px] leading-[22px] transition-colors duration-200",
                isNext ? "font-medium" : "text-muted-foreground",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "grid size-6 shrink-0 place-items-center rounded-full text-[12px] font-semibold nums",
                  isDone ? "bg-wallet-tint text-wallet-ink" : "bg-muted",
                  isNext && "bg-foreground text-background",
                )}
              >
                {isDone ? <DrawnCheck size={13} /> : i + 1}
              </span>
              <span className="min-w-0 flex-1">{t(`guide.steps.${step}`)}</span>
              {step === "again" && showsPayments && (
                <AfterMovePayments className="basis-full pl-9 font-normal text-foreground" />
              )}
            </li>
          );
        })}
      </ol>
      {left === null ? (
        <div className="flex items-center justify-between gap-3 border-t border-border py-2 pr-2 pl-5">
          <p className="text-[15px] leading-[22px]">{t("guide.done")}</p>
          {/* It ends with the number off. Then the first thing to try again is a new number. */}
          <Button
            variant="ghost"
            onClick={mine.kind === "unlinked" ? actions.startOver : actions.restartGuide}
            className="h-10 rounded-xl px-3"
          >
            {t("guide.again")}
          </Button>
        </div>
      ) : (
        act &&
        next &&
        next !== "link" && (
          <div className="guide-action px-4 pb-4">
            <Button className={primaryClass} disabled={isChanging(mine) || trying} onClick={act}>
              {next === "again" && !guide.afterMove?.old
                ? t("guide.afterMove.sendNew", { money })
                : t(`guide.actions.${next}`, { money })}
            </Button>
          </div>
        )
      )}
    </m.section>
  );
}
