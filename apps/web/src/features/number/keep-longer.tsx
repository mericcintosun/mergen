/**
 * When the link ends, and the quiet button that makes it last longer. What comes of the press is
 * said right here, next to the button and not up at the card.
 *
 * A made-up number takes that one press. A person's own number is shown to be theirs again,
 * because numbers change hands: the press opens Telegram, and the rest is as it was the first
 * time.
 *
 * Once the link has ended nobody can pay the number. The same button then links it again, as the
 * one thing to do on this screen.
 */
import { useEffect, useRef, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { m } from "motion/react";
import { Spinner } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { listEntry } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { claimOf, loginBehind } from "@/state/machine";
import { useMergen } from "@/state/store";
import { hasEnded } from "@/state/time";
import { AskLogin, problemKey, useLogin, type Asking } from "../onboarding/ask-login";
import { Checking, Confirm } from "../onboarding/checking";
import { clockText, dayText, endsText, useNow } from "../shared/clock";
import { primaryClass, quietClass } from "../shared/parts";
import { useUnlockMethod, useWalletName } from "../wallets/use-names";

export function KeepLonger({ className }: { className?: string }) {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const { mine } = state;
  const problem = mine.kind === "linked" && mine.problem?.what === "keep" ? mine.problem : null;
  const now = useNow(problem?.retryUntil ? 1000 : undefined);
  // Without an answer from Telegram there is nothing to go on with, and nothing was changed.
  const asking = useLogin(() => actions.answerProof(null));
  const button = useRef<HTMLButtonElement>(null);

  // The button makes room while it works. Whoever pressed it with a keyboard finds it again.
  const keeping = mine.kind === "keeping";
  const kept = useRef(keeping);
  useEffect(() => {
    if (kept.current && !keeping && document.activeElement === document.body)
      button.current?.focus({ preventScroll: true });
    kept.current = keeping;
  }, [keeping]);

  const claim = claimOf(mine);
  if (!claim || mine.kind === "unlinked") return null;
  const { record } = claim;
  const ended = hasEnded(record.expiresAt, now);
  const login = loginBehind(state, record);
  const own = login === "telegram";
  // What it takes is said for as long as Telegram has not been asked, or has not answered.
  const telegramNext = own && (mine.kind !== "keeping" || mine.proof !== null);
  const ends = endsText(t, record.expiresAt, now);
  const waiting = problem?.retryUntil != null && problem.retryUntil > now;
  /** A number of the person's own that leads to a wallet which is gone with this page. */
  const passing = own && claim.wallet.kind === "test";
  /** Somebody else has the number by now, and to ask once more gets the same answer. */
  const gone = problem?.reason === "taken";
  // A practice number is there for a day, to look around with. Nobody keeps it for longer, so
  // the way on after that day is another number.
  if (login === "practice") {
    return (
      <div className={cn("flex flex-col gap-3 text-center", className)}>
        <p className="text-[13px] leading-[18px] text-muted-foreground">
          {ended ? t("keep.ended") : ends}
        </p>
        {ended && <NewNumber />}
      </div>
    );
  }

  const press = () => {
    const question = actions.keepNumber();
    // In the same moment: a browser opens a window only from within the press.
    if (question) void asking.ask("telegram", question);
  };

  const said = () => {
    if (problem) {
      const remaining = problem.retryUntil ? clockText(t, problem.retryUntil, now) : "";
      return t(`keep.errors.${problem.reason}`, { remaining });
    }
    // The link in place of the window has said its part where it was.
    const { problem: no } = asking;
    const isOver = no?.reason === "refused" || no?.reason === "inside_telegram";
    return mine.kind === "linked" && no && isOver ? t(problemKey(no)) : null;
  };
  const wrong = said();

  return (
    <div className={cn("flex flex-col gap-1 text-center", className)}>
      {!gone && (
        <p className="pb-1 text-[13px] leading-[18px] text-pretty text-muted-foreground">
          {ended && t(telegramNext ? "keep.endedOwn" : "keep.ended")}
          {!ended && passing && t("keep.passing", { ends })}
          {!ended && !passing && t(telegramNext ? "keep.renew" : "keep.after", { ends })}
        </p>
      )}
      {wrong && (
        <p role="alert" className="pb-1 text-[15px] leading-[22px] text-pretty text-destructive">
          {wrong}
        </p>
      )}
      <div role="status">
        <Working />
        {mine.kind === "linked" && mine.kept && !ended && (
          <p className="pb-1 text-[15px] leading-[22px] text-pretty">
            {t("keep.done", { date: dayText(record.expiresAt) })}
          </p>
        )}
      </div>
      {keeping && <Steps asking={asking} />}
      {gone && <NewNumber ref={button} />}
      {!keeping && !gone && (ended || !passing) && (
        <Button
          ref={button}
          variant={ended ? "default" : "ghost"}
          className={ended ? primaryClass : cn(quietClass, "w-auto self-center px-4")}
          disabled={waiting || mine.kind !== "linked"}
          onClick={press}
        >
          {t(ended ? "keep.again" : "keep.action")}
        </Button>
      )}
    </div>
  );
}

/** The way on when this number does not come back to the person. The wallet stays. */
function NewNumber({ ref }: { ref?: Ref<HTMLButtonElement> }) {
  const { t } = useTranslation();
  const { actions } = useMergen();
  return (
    <Button ref={ref} className={primaryClass} onClick={actions.startOver}>
      {t("off.again")}
    </Button>
  );
}

/** What is happening, or what the wallet is about to ask. */
function Working() {
  const { t } = useTranslation();
  const { state } = useMergen();
  const nameOf = useWalletName();
  const method = useUnlockMethod();
  const { mine } = state;
  if (mine.kind !== "keeping" || mine.proof) return null;
  const { stage, claim } = mine;
  const words = () => {
    if (stage === "money") return t("setup.steps.wallet.money");
    if (stage === "proof") return t("setup.steps.number.checking");
    if (stage !== "confirm" && stage !== "approve") return t("keep.working");
    return claim.wallet.kind === "passkey"
      ? t("tray.sending.approvePasskey", { method })
      : t("move.approve", { wallet: nameOf(claim.wallet) });
  };
  return (
    // As tall as the button it takes the place of, so nothing under it jumps.
    <m.p
      {...listEntry}
      className="flex min-h-11 items-center justify-center gap-2 text-[15px] leading-[22px]"
    >
      {/* Nothing runs while the app waits for a press, so nothing turns. */}
      {stage !== "confirm" && <Spinner className="size-4" />}
      {words()}
    </m.p>
  );
}

/** What the person does for it, or can still leave. */
function Steps({ asking }: { asking: Asking }) {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const { mine } = state;
  if (mine.kind !== "keeping") return null;
  if (mine.proof) {
    return (
      <m.div {...listEntry}>
        <AskLogin asking={asking} proof={mine.proof} without={t("setup.stop")} />
      </m.div>
    );
  }
  if (mine.stage === "proof") return <Checking since={mine.checkingSince} />;
  if (mine.stage === "confirm") return <Confirm />;
  // Nothing happens until the wallet answers. A passkey's own window has its way out.
  if (mine.stage !== "approve" || mine.claim.wallet.kind !== "own") return null;
  return (
    <Button
      variant="ghost"
      className={cn(quietClass, "w-auto self-center px-4")}
      onClick={actions.stopChange}
    >
      {t("setup.stop")}
    </Button>
  );
}
