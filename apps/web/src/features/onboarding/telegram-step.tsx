/**
 * The one thing a person does to show that a number is theirs: say yes in Telegram. Then this
 * device checks the answer, and the wallet may need one more press.
 *
 * Two screens need these parts: setting up a number, and making its link last longer.
 */
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/i18n";
import type { ProofRequest } from "@/state/machine";
import { useMergen } from "@/state/store";
import { clockText, useNow } from "../shared/clock";
import { primaryClass, quietClass } from "../shared/parts";
import { useUnlockMethod } from "../wallets/use-names";
import { askTelegram, hearTelegram, telegramLink } from "./telegram";

export type TelegramProblem = "blocked" | "no_answer" | "inside_telegram" | "refused";

/** How asking Telegram stands. It outlives the button, which is there only while the app waits. */
export interface Telegram {
  problem: TelegramProblem | null;
  setProblem: (problem: TelegramProblem) => void;
  /** No window opened for the app. From then on the person opens it, with the link. */
  byLink: boolean;
  /** Opens Telegram's window and passes the answer on. Call it from a press, and right away. */
  ask: (question: ProofRequest) => Promise<void>;
}

/** `onNo` is told when Telegram gave no answer and its window is gone. */
export function useTelegram(onNo?: () => void): Telegram {
  const { actions } = useMergen();
  const language = useLanguage();
  const [problem, setProblem] = useState<TelegramProblem | null>(null);
  const [byLink, setByLink] = useState(false);
  /** Counts the presses. A second one uses the same window again, and only the last one waits. */
  const presses = useRef(0);

  const ask = async (question: ProofRequest) => {
    const press = ++presses.current;
    setProblem(null);
    setByLink(false);
    // The window has to open inside the press itself, or the browser blocks it.
    const answer = await askTelegram({ ...question, language });
    if (answer.ok) return actions.answerProof(answer.idToken);
    if (press !== presses.current) return;
    if (answer.reason === "blocked") setByLink(true);
    // Somebody who closed the window knows that they did.
    if (answer.reason !== "closed") setProblem(answer.reason);
    if (answer.reason !== "blocked") onNo?.();
  };

  return { problem, setProblem, byLink, ask };
}

/**
 * The button that opens Telegram's window, and a quiet one to go on without it.
 *
 * The app opens the window. Some browsers open none for this page, whatever their own settings
 * say: a page blocker can stand in the way. Then the button becomes a link, which the browser
 * follows by itself, and the page listens for the answer of whatever window that opens.
 */
export function AskTelegram({
  question,
  telegram,
  without,
}: {
  question: ProofRequest;
  telegram: Telegram;
  /** What the quiet button says. */
  without: string;
}) {
  const { t } = useTranslation();
  const { actions } = useMergen();
  const language = useLanguage();
  const { problem, setProblem, byLink, ask } = telegram;
  const link = useRef<HTMLAnchorElement>(null);
  /** From a press on the link until Telegram's page has said something. */
  const away = useRef(false);
  /** The link's menu was opened. It can open a tab too, and tells this page nothing about it. */
  const menu = useRef(false);

  useEffect(() => {
    if (!byLink) return;
    // The button that was pressed is gone. Somebody with a keyboard goes on from the link.
    link.current?.focus();
    const stop = hearTelegram((reply) => {
      away.current = false;
      menu.current = false;
      if (reply.ok) actions.answerProof(reply.idToken);
      else setProblem("refused");
    });
    // A page behind a link cannot be watched, so nobody knows when it was closed. What can be
    // known: the person is looking at this page again, and nothing has come.
    const back = () => {
      if (document.visibilityState !== "visible") {
        // Leaving this page after the link's menu is taken for a visit to the tab it opened.
        if (menu.current) away.current = true;
        menu.current = false;
        return;
      }
      if (!away.current) return;
      away.current = false;
      setProblem("no_answer");
    };
    window.addEventListener("focus", back);
    document.addEventListener("visibilitychange", back);
    return () => {
      stop();
      window.removeEventListener("focus", back);
      document.removeEventListener("visibilitychange", back);
    };
  }, [byLink, actions, setProblem]);

  /**
   * The middle button, or a press with a key held, opens a tab that the browser gives no way
   * back to this page: its answer would go nowhere. So the app makes a plain press of it.
   */
  const pressPlainly = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    event.currentTarget.click();
  };

  return (
    <div className="flex flex-col gap-1">
      {problem && (
        <p role="alert" className="pb-2 text-[15px] leading-[22px] text-pretty">
          {t(`setup.telegramErrors.${problem}`)}
        </p>
      )}
      {byLink ? (
        <Button asChild className={primaryClass}>
          <a
            ref={link}
            {...telegramLink({ ...question, language })}
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
                return pressPlainly(event);
              away.current = true;
            }}
            onAuxClick={(event) => {
              if (event.button === 1) pressPlainly(event);
            }}
            onContextMenu={() => {
              menu.current = true;
            }}
          >
            {t("setup.telegramLink")}
            <ArrowUpRight aria-hidden />
          </a>
        </Button>
      ) : (
        <Button className={primaryClass} onClick={() => void ask(question)}>
          {t("setup.telegram")}
        </Button>
      )}
      <Button variant="ghost" className={quietClass} onClick={() => actions.answerProof(null)}>
        {without}
      </Button>
    </div>
  );
}

/**
 * While this device checks Telegram's answer. Nobody can tell how far it is, so the screen says
 * how long it takes and how long it has been, and makes up nothing in between.
 */
export function Checking() {
  const { t } = useTranslation();
  const { actions } = useMergen();
  const [since] = useState(() => Date.now());
  const now = useNow(1000);
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-col gap-1 rounded-2xl bg-muted/60 px-4 py-3.5 text-left text-[15px] leading-[22px]">
        <div className="flex items-start justify-between gap-5">
          <p className="min-w-0 text-pretty">{t("setup.checking.body")}</p>
          <span
            role="timer"
            aria-label={t("setup.checking.elapsed")}
            className="font-mono font-medium nums"
          >
            {clockText(t, now, since)}
          </span>
        </div>
        <p className="text-pretty text-muted-foreground">{t("setup.checking.keep")}</p>
      </div>
      <Button variant="ghost" className={quietClass} onClick={actions.stopChange}>
        {t("setup.stop")}
      </Button>
    </div>
  );
}

/** The wallet has closed again while the person was at Telegram. Their press opens it. */
export function Confirm() {
  const { t } = useTranslation();
  const { actions } = useMergen();
  const method = useUnlockMethod();
  const [asking, setAsking] = useState(false);
  const [refused, setRefused] = useState(false);

  const confirm = async () => {
    setAsking(true);
    setRefused(false);
    const opened = await actions.confirmLink();
    setAsking(false);
    setRefused(!opened);
  };

  return (
    <div className="flex flex-col gap-1">
      {refused && (
        <p role="alert" className="pb-2 text-[15px] leading-[22px] text-pretty">
          {t("open.errors.cancelled")}
        </p>
      )}
      <Button className={primaryClass} disabled={asking} onClick={() => void confirm()}>
        {t("setup.confirm", { method })}
      </Button>
      <Button variant="ghost" className={quietClass} onClick={actions.stopChange}>
        {t("setup.stop")}
      </Button>
    </div>
  );
}
