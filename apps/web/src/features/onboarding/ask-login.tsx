/**
 * The one thing a person does to use a number of their own: say yes in Telegram. Whoever only
 * wants to look can take the practice login in its place. That is a page of ours for made-up
 * numbers, and it says so. What comes after it is the same (state/effects/number.ts).
 *
 * The app opens the login's window. Some browsers open none for this page, whatever their own
 * settings say: a page blocker can stand in the way. Then the buttons become links, which the
 * browser follows by itself, and the page listens for the answer of whatever window that opens.
 */
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/i18n";
import { practiceLogin, telegramLogin } from "@/lib/deployment";
import { cn } from "@/lib/utils";
import type { Login, ProofRequest } from "@/state/machine";
import { useMergen } from "@/state/store";
import { primaryClass, quietClass } from "../shared/parts";
import { askTelegram, hearTelegram, telegramLink } from "./telegram";

/** Where people log in. Both pages answer in the same way. */
const ADDRESS: Record<Login, string> = { telegram: telegramLogin, practice: practiceLogin };

type Reason = "blocked" | "no_answer" | "inside_telegram" | "refused";

/** What went wrong, in the words of the login that it was about. */
const problemKey = (login: Login, reason: Reason) =>
  login === "telegram" || reason === "inside_telegram"
    ? (`setup.telegramErrors.${reason}` as const)
    : (`setup.practice.errors.${reason}` as const);

/** What the button of a login says. The practice login is only an offer until it is in front. */
function labelKey(login: Login, inFront: boolean, byLink: boolean) {
  if (login === "telegram") return byLink ? "setup.telegramLink" : "setup.telegram";
  if (!inFront) return "setup.practice.offer";
  return byLink ? "setup.practice.link" : "setup.practice.open";
}

/** `front`: the login with the filled button. The other one is a quiet line under it. */
export function AskLogin({ proof, front }: { proof: ProofRequest; front: Login }) {
  const { t } = useTranslation();
  const { actions } = useMergen();
  const language = useLanguage();
  const [problem, setProblem] = useState<{ login: Login; reason: Reason } | null>(null);
  /** No window opened for the app. From then on the person opens it, with a link. */
  const [byLink, setByLink] = useState(false);
  const link = useRef<HTMLAnchorElement>(null);
  /** The login whose link was pressed, until its page has said something. */
  const away = useRef<Login | null>(null);
  /** The same for a link's menu. It can open a tab too, and tells this page nothing about it. */
  const menu = useRef<Login | null>(null);

  const hasPractice = proof.practice !== null;
  const questionFor = (login: Login) => {
    const { clientId, nonce } = (login === "practice" && proof.practice) || proof;
    return { clientId, nonce, language };
  };

  const ask = async (login: Login) => {
    setProblem(null);
    // The window has to open inside the press itself, or the browser blocks it.
    const answer = await askTelegram(questionFor(login), ADDRESS[login]);
    if (answer.ok) return actions.answerProof(answer.idToken, login);
    if (answer.reason === "blocked") {
      setByLink(true);
      // The next thing to press is the link to this one.
      actions.chooseLogin(login);
    }
    // Somebody who closed the window knows that they did.
    if (answer.reason !== "closed") setProblem({ login, reason: answer.reason });
  };

  useEffect(() => {
    if (!byLink) return;
    // The button that was pressed is gone. Somebody with a keyboard goes on from the link.
    link.current?.focus();
    // Telegram's page and ours are told apart by where they are.
    const hear = (login: Login) =>
      hearTelegram((reply) => {
        away.current = null;
        menu.current = null;
        if (reply.ok) actions.answerProof(reply.idToken, login);
        else setProblem({ login, reason: "refused" });
      }, ADDRESS[login]);
    const stops = [hear("telegram"), ...(hasPractice ? [hear("practice")] : [])];
    // A page behind a link cannot be watched, so nobody knows when it was closed. What can be
    // known: the person is looking at this page again, and nothing has come.
    const back = () => {
      if (document.visibilityState !== "visible") {
        // Leaving this page after the link's menu is taken for a visit to the tab it opened.
        away.current = menu.current ?? away.current;
        menu.current = null;
        return;
      }
      if (!away.current) return;
      setProblem({ login: away.current, reason: "no_answer" });
      away.current = null;
    };
    window.addEventListener("focus", back);
    document.addEventListener("visibilitychange", back);
    return () => {
      for (const stop of stops) stop();
      window.removeEventListener("focus", back);
      document.removeEventListener("visibilitychange", back);
    };
  }, [byLink, hasPractice, actions]);

  /**
   * The middle button, or a press with a key held, opens a tab that the browser gives no way
   * back to this page: its answer would go nowhere. So the app makes a plain press of it.
   */
  const pressPlainly = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    event.currentTarget.click();
  };

  const button = (login: Login) => {
    const inFront = login === front;
    const label = t(labelKey(login, inFront, byLink));
    const look = {
      variant: inFront ? ("default" as const) : ("ghost" as const),
      // The offer is a whole sentence, which needs two lines on a narrow phone.
      className: inFront
        ? primaryClass
        : cn(quietClass, "h-auto min-h-11 py-2 leading-[22px] text-balance whitespace-normal"),
    };
    if (!byLink) {
      return (
        <Button key={login} {...look} onClick={() => void ask(login)}>
          {label}
        </Button>
      );
    }
    return (
      <Button key={login} asChild {...look}>
        <a
          ref={inFront ? link : undefined}
          {...telegramLink(questionFor(login), ADDRESS[login])}
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
              return pressPlainly(event);
            away.current = login;
          }}
          onAuxClick={(event) => {
            if (event.button === 1) pressPlainly(event);
          }}
          onContextMenu={() => {
            menu.current = login;
          }}
        >
          {label}
          <ArrowUpRight aria-hidden />
        </a>
      </Button>
    );
  };

  return (
    <div className="flex flex-col gap-1">
      {problem && (
        <p role="alert" className="pb-2 text-[15px] leading-[22px] text-pretty">
          {t(problemKey(problem.login, problem.reason))}
        </p>
      )}
      {button(front)}
      {hasPractice && button(front === "telegram" ? "practice" : "telegram")}
      <Button variant="ghost" className={quietClass} onClick={() => actions.answerProof(null)}>
        {t("setup.madeUp")}
      </Button>
    </div>
  );
}
