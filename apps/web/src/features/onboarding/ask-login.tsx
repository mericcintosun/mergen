/**
 * The one thing a person does to show that a number is theirs: say yes in Telegram. Whoever only
 * wants to look can take the practice login in its place. That is a page of ours for made-up
 * numbers, and it says so. What comes after it is the same (state/effects/number.ts).
 *
 * Two screens need this: setting up a number, and making its link last longer.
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
interface Problem {
  login: Login;
  reason: Reason;
}

/** What went wrong, in the words of the login that it was about. */
export const problemKey = ({ login, reason }: Problem) =>
  login === "telegram" || reason === "inside_telegram"
    ? (`setup.telegramErrors.${reason}` as const)
    : (`setup.practice.errors.${reason}` as const);

/** What the button of a login says. The practice login is only an offer until it is in front. */
function labelKey(login: Login, inFront: boolean, byLink: boolean) {
  if (login === "telegram") return byLink ? "setup.telegramLink" : "setup.telegram";
  if (!inFront) return "setup.practice.offer";
  return byLink ? "setup.practice.link" : "setup.practice.open";
}

const questionFor = (login: Login, proof: ProofRequest) => {
  const { clientId, nonce } = (login === "practice" && proof.practice) || proof;
  return { clientId, nonce };
};

/** How asking stands. It outlives the buttons, which are there only while the app waits. */
export interface Asking {
  problem: Problem | null;
  setProblem: (problem: Problem) => void;
  /** The login whose window is open right now. */
  open: Login | null;
  /** No window opened for the app. From then on the person opens it, with a link. */
  byLink: boolean;
  /** Opens the login's window and passes the answer on. Call it from a press, and right away. */
  ask: (login: Login, proof: ProofRequest) => Promise<void>;
}

/** `onNo` is told when the login gave no answer and its window is gone. */
export function useLogin(onNo?: () => void): Asking {
  const { actions } = useMergen();
  const language = useLanguage();
  const [problem, setProblem] = useState<Problem | null>(null);
  const [open, setOpen] = useState<Login | null>(null);
  const [byLink, setByLink] = useState(false);
  /** Counts the presses. A second one uses the same window again, and only the last one waits. */
  const presses = useRef(0);

  const ask = async (login: Login, proof: ProofRequest) => {
    const press = ++presses.current;
    setProblem(null);
    setByLink(false);
    setOpen(login);
    // The window has to open inside the press itself, or the browser blocks it.
    const answer = await askTelegram({ ...questionFor(login, proof), language }, ADDRESS[login]);
    if (press === presses.current) setOpen(null);
    if (answer.ok) return actions.answerProof(answer.idToken, login);
    if (press !== presses.current) return;
    const { reason } = answer;
    if (reason === "blocked") {
      setByLink(true);
      // The next thing to press is the link to this one.
      actions.chooseLogin(login);
    }
    // Somebody who closed the window knows that they did.
    if (reason !== "closed") setProblem({ login, reason });
    if (reason !== "blocked") onNo?.();
  };

  return { problem, setProblem, open, byLink, ask };
}

/** `front`: the login with the filled button. The other one is a quiet line under it. */
export function AskLogin({
  asking,
  proof,
  front = "telegram",
  without,
}: {
  asking: Asking;
  proof: ProofRequest;
  front?: Login;
  /** What the button says that goes on without a login. */
  without: string;
}) {
  const { t } = useTranslation();
  const { actions } = useMergen();
  const language = useLanguage();
  const { problem, setProblem, open, byLink, ask } = asking;
  const link = useRef<HTMLAnchorElement>(null);
  /** The login whose link was pressed, until its page has said something. */
  const away = useRef<Login | null>(null);
  /** The same for a link's menu. It can open a tab too, and tells this page nothing about it. */
  const menu = useRef<Login | null>(null);
  const hasPractice = proof.practice !== null;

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
  }, [byLink, hasPractice, actions, setProblem]);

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
      // These say a whole sentence, which needs two lines on a narrow phone.
      className: cn(
        inFront ? primaryClass : quietClass,
        "h-auto leading-[22px] text-balance whitespace-normal",
        inFront ? "min-h-12 py-[13px]" : "min-h-11 py-2",
      ),
    };
    if (!byLink) {
      return (
        <Button key={login} {...look} onClick={() => void ask(login, proof)}>
          {label}
        </Button>
      );
    }
    return (
      <Button key={login} asChild {...look}>
        <a
          ref={inFront ? link : undefined}
          {...telegramLink({ ...questionFor(login, proof), language }, ADDRESS[login])}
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
          {t(problemKey(problem))}
        </p>
      )}
      <div role="status">
        {open && (
          <p className="pb-2 text-[15px] leading-[22px] text-pretty">{t(`setup.open.${open}`)}</p>
        )}
      </div>
      {button(front)}
      {hasPractice && button(front === "telegram" ? "practice" : "telegram")}
      <Button variant="ghost" className={quietClass} onClick={() => actions.answerProof(null)}>
        {without}
      </Button>
    </div>
  );
}
