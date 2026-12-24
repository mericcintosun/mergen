/**
 * The guide: six things worth trying once, each ticked by a real result and never by a press.
 * The next one carries the one primary button of the screen. A phone shows only that one, as the
 * heading of the card, over a bar with six parts. A large screen has room for the list. It can be
 * hidden for good.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { m, useReducedMotion } from "motion/react";
import { X } from "lucide-react";
import { DrawnCheck, Spinner } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { enter } from "@/lib/motion";
import { useIsWide } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";
import { GUIDE_STEPS, guideNext, isTrying, type GuideStep } from "@/state/machine";
import { useMergen } from "@/state/store";
import { primaryClass } from "../shared/parts";
import { AfterMovePayments, theAmount } from "./after-move";

/** How long the number has the screen, with what just came of it, before the page goes on. */
const SEE_NUMBER_MS = 1_600;

/**
 * Brings the card into view when another step is up. On a phone it is under the number, and its
 * end is then below the edge. The button waits at the edge and covers what is there: the words
 * that say what it is for, and what comes of the two payments after a change of wallets. Where
 * all of the card is in view already nothing moves.
 *
 * It happens by itself once for each step. Whoever comes back to the screen later, or keeps the
 * number for longer, is looking for something else.
 */
function useInView(step: GuideStep | null) {
  const { state, actions } = useMergen();
  const { seen } = state.guide;
  const card = useRef<HTMLElement>(null);
  const reduce = useReducedMotion();
  const show = useCallback(() => {
    card.current?.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
  }, [reduce]);
  useEffect(() => {
    if (step === null || step === seen) return;
    const from = window.scrollY;
    const id = window.setTimeout(() => {
      actions.guideSeen(step);
      // Somebody who has moved the page meanwhile is looking at something.
      if (window.scrollY !== from) return;
      const box = card.current?.getBoundingClientRect();
      if (step === "again" || (box && box.bottom > window.innerHeight)) show();
    }, SEE_NUMBER_MS);
    return () => window.clearTimeout(id);
  }, [step, seen, actions, show]);
  return { card, show };
}

export interface GuideCardProps {
  onMove?: () => void;
  onTurnOff?: () => void;
  /** How the change goes that is under way, if there is one. It takes the place of the button. */
  working?: string;
  className?: string;
}

export function GuideCard({ onMove, onTurnOff, working, className }: GuideCardProps) {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const isWide = useIsWide();
  const { activity, guide, mine } = state;

  // A number that is off can only be paid. A step that was skipped stays open, and is not the
  // one to do now: it waits for the next number.
  const left = guideNext(state);
  const off = mine.kind === "unlinked" && left !== null;
  const next = off ? (guide.done.blocked ? null : "blocked") : left;
  const linked = mine.kind === "linked" || mine.kind === "keeping";
  const payments = linked && (next === "again" || next === "unlink") && guide.afterMove !== null;

  // What came of the two payments stays until the person goes on. A phone has room for one step,
  // so there it takes a press. Whoever has seen the next step comes back to that one.
  const [wentOn, setWentOn] = useState(false);
  const answered = payments && next === "unlink" && !isWide && !wentOn && guide.seen !== "unlink";
  const { card, show } = useInView(mine.kind === "linked" && !answered ? next : null);
  useEffect(() => {
    if (wentOn) show();
  }, [wentOn, show]);
  if (guide.hidden) return null;

  const sendBoth = () => {
    setWentOn(false);
    actions.sendAfterMove();
    // The person asked for them, so they come into view wherever the page is, and only now: what
    // Stellar answers must not pull back somebody who scrolls on.
    show();
  };
  // The amount that Pay starts with, written as on every other screen.
  const money = theAmount();
  // The one for the old wallet is sent once. After it was stopped, only the new one is tried again.
  const { old, fresh } = guide.afterMove ?? {};
  const onlyNew = !old || (old.status === "stopped" && fresh?.status === "failed");
  const buttons: Partial<Record<GuideStep, { words: string; act?: () => void }>> = {
    receive: { words: t("guide.actions.receive", { money }), act: actions.payOwnNumber },
    move: { words: t("guide.actions.move"), act: onMove },
    again: {
      words: onlyNew ? t("guide.afterMove.sendNew", { money }) : t("guide.actions.again"),
      act: sendBoth,
    },
    unlink: { words: t("guide.actions.unlink"), act: onTurnOff },
    // "Your number is off" has the button for the last one itself.
  };
  const button = answered
    ? { words: t("guide.next"), act: () => setWentOn(true) }
    : next && buttons[next];

  // Whether there was nothing to stop: no payment had been approved before the change. The two
  // payments are gone from the card once the number is off, and Activity still knows.
  const nothingToStop = guide.afterMove
    ? !guide.afterMove.old
    : guide.done.again && !activity.some((item) => item.kind === "refused");
  const titleOf = (step: GuideStep) =>
    step === "again" && nothingToStop
      ? t("guide.afterMove.onlyNewTitle")
      : t(`guide.steps.${step}`);
  // Keeping the number for longer can ask for a login. That has the main button then.
  const free = mine.kind !== "keeping" && mine.kind !== "unlinked";
  /** The one step that a phone shows. */
  const shown = answered ? "again" : next;
  const done = GUIDE_STEPS.filter((step) => guide.done[step]).length;
  // On a phone it stands beside the bar, so that the heading has the whole line.
  const count = (
    <span className="shrink-0 text-[13px] leading-[18px] whitespace-nowrap text-muted-foreground nums">
      {t("guide.progress", { done, total: GUIDE_STEPS.length })}
    </span>
  );

  return (
    <m.section
      ref={card}
      layout="position"
      transition={enter}
      aria-labelledby="guide-title"
      // The header has its room already (index.css), and in a low window more would push the last
      // line behind the button.
      className={cn("scroll-mb-5 rounded-[20px] bg-card shadow-card", className)}
    >
      <div className="flex items-start gap-3 pt-3 pr-2 pl-5">
        <h2
          id="guide-title"
          className="sr-only text-[15px] leading-9 font-semibold lg:not-sr-only lg:flex-1"
        >
          {t("guide.title")}
        </h2>
        <p
          aria-live="polite"
          className="min-w-0 flex-1 py-1.5 text-[17px] leading-6 font-semibold text-pretty lg:hidden"
        >
          {left === null ? t("guide.done") : shown ? titleOf(shown) : t("guide.rest")}
        </p>
        {isWide && <span className="py-[9px]">{count}</span>}
        <Button
          variant="ghost"
          aria-label={t("guide.hide")}
          onClick={actions.hideGuide}
          className="size-9 rounded-full text-muted-foreground"
        >
          <X className="size-4" aria-hidden />
        </Button>
      </div>
      {/* On a phone the button waits at the bottom edge. It comes up to the top of this part and
          no further, so it never covers the line above, which says what it is for. */}
      <div>
        <div className="flex flex-col gap-3 px-5 pt-1.5 pb-4 lg:hidden">
          <div className="flex items-center gap-3">
            <div aria-hidden className="flex flex-1 gap-1.5">
              {GUIDE_STEPS.map((step) => (
                <span
                  key={step}
                  className={cn(
                    "h-1 flex-1 rounded-full transition-colors duration-300",
                    guide.done[step]
                      ? "bg-wallet"
                      : step === next
                        ? "bg-foreground/25"
                        : "bg-muted",
                  )}
                />
              ))}
            </div>
            {!isWide && count}
          </div>
          {shown === "again" && payments && <AfterMovePayments />}
          {shown === "unlink" && <Hint />}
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
                <span className="min-w-0 flex-1">{titleOf(step)}</span>
                {step === "again" && payments && (
                  <AfterMovePayments className="basis-full pl-9 font-normal text-foreground" />
                )}
                {step === "unlink" && isNext && (
                  <Hint className="-mt-2 basis-full pl-9 font-normal" />
                )}
              </li>
            );
          })}
        </ol>
        {left === null ? (
          <div className="flex items-center justify-center gap-3 border-t border-border py-2 pr-2 pl-2 lg:justify-between lg:pl-5">
            <p className="hidden text-[15px] leading-[22px] lg:block">{t("guide.done")}</p>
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
          button?.act &&
          free && (
            <div className="guide-action px-4 pb-4">
              {working ? (
                // The line under the number says it to whoever listens (features/number).
                <p
                  aria-hidden
                  className="flex min-h-12 items-center justify-center gap-2 text-[15px] leading-[22px]"
                >
                  <Spinner className="size-4 shrink-0" />
                  {working}
                </p>
              ) : (
                <Button
                  className={primaryClass}
                  disabled={mine.kind !== "linked" || isTrying(state)}
                  onClick={button.act}
                >
                  {button.words}
                </Button>
              )}
            </div>
          )
        )}
      </div>
    </m.section>
  );
}

/** What turning the number off means, before the button for it. */
function Hint({ className }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <p className={cn("text-[14px] leading-5 text-pretty text-muted-foreground", className)}>
      {t("guide.unlinkHint")}
    </p>
  );
}
