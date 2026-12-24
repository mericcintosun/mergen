/**
 * The first screen of the app: a wallet, a number and the link between them, in three steps of
 * which the person does one. Everything that is not that one press is quiet and underneath.
 *
 * Where the browser cannot keep a wallet, the same press makes a test wallet instead, and the
 * first step says so before anything happens.
 */
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { ArrowUpRight } from "lucide-react";
import { m } from "motion/react";
import { passkeySupport } from "@mergenpay/passkey/support";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/i18n";
import { enter } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { walletBefore } from "@/state/machine";
import { useMergen } from "@/state/store";
import type { WalletKind } from "@/state/wallets/types";
import { clockText, useNow } from "../shared/clock";
import { primaryClass, quietClass } from "../shared/parts";
import { OwnWalletTray } from "../wallets/own-wallet-tray";
import { useUnlockMethod } from "../wallets/use-names";
import { askTelegram, hearTelegram, telegramLink } from "./telegram";
import { SetupPicture } from "./setup-picture";
import { SetupSteps, waitsForPress } from "./setup-steps";

const fade = {
  initial: { opacity: 0, y: 6 },
  animate: { opacity: 1, y: 0, transition: enter },
};

/** The kind of wallet "Start" makes: one that stays, unless this browser cannot keep it. */
function useUsualWallet(): WalletKind {
  const [kind, setKind] = useState<WalletKind>("passkey");
  useEffect(() => {
    let left = false;
    void passkeySupport({ orSmart: true }).then((support) => {
      if (!left && support === "no") setKind("test");
    });
    return () => {
      left = true;
    };
  }, []);
  return kind;
}

export function SetupScreen() {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const usual = useUsualWallet();
  const [choosing, setChoosing] = useState(false);
  const { mine } = state;
  const before = walletBefore(state);
  const how = mine.kind === "setup" ? mine.how : usual;
  const own = mine.kind === "setup" && mine.source === "telegram";
  // The person's wallet agreed and linking has started: the steps take over from the tray.
  if (choosing && mine.kind === "setup") setChoosing(false);

  return (
    <div className="grid gap-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)] lg:items-center lg:gap-16">
      <div className="lg:order-last">
        <SetupPicture mine={mine} before={before} />
      </div>
      <div className="flex flex-col gap-7 lg:gap-9">
        <div className="flex flex-col gap-2">
          <h1 className="text-[30px] leading-9 font-semibold tracking-[-0.018em] text-balance lg:text-[44px] lg:leading-[50px]">
            {t("setup.title")}
          </h1>
          <p className="text-[17px] leading-6 text-pretty text-muted-foreground lg:text-[19px] lg:leading-7">
            {t(own ? "setup.leadOwn" : before ? "setup.leadBack" : "setup.lead")}
          </p>
        </div>
        <SetupSteps mine={mine} how={how} before={before} />
        {mine.kind === "setup" ? (
          // Where the next thing is a press, it stays in view on a small window, like "Start".
          <m.div
            key="working"
            {...fade}
            className={cn("lg:max-w-[420px]", waitsForPress(mine) && "setup-action z-10")}
          >
            <Working />
          </m.div>
        ) : (
          <Start usual={usual} onOwnWallet={() => setChoosing(true)} />
        )}
      </div>
      <OwnWalletTray
        purpose="link"
        open={choosing}
        onClose={() => setChoosing(false)}
        onUseOurs={() => {
          setChoosing(false);
          actions.start(usual);
        }}
      />
    </div>
  );
}

function Start({ usual, onOwnWallet }: { usual: WalletKind; onOwnWallet: () => void }) {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  return (
    <>
      {/* In a small window it stays at the bottom edge until its own place comes into view. */}
      <div className="setup-action z-10 lg:max-w-[420px]">
        <Button className={primaryClass} onClick={() => actions.start(usual)}>
          {t("setup.start")}
        </Button>
      </div>
      <div className="-mt-4 flex flex-col gap-3 lg:-mt-6 lg:max-w-[420px]">
        <div className="flex flex-col">
          <Button
            variant="ghost"
            aria-haspopup="dialog"
            className={quietClass}
            onClick={() => {
              onOwnWallet();
              actions.findWallets();
            }}
          >
            {t("setup.own")}
          </Button>
          {state.telegram && (
            <Button
              variant="ghost"
              className={quietClass}
              onClick={() => actions.start(usual, "telegram")}
            >
              {t("setup.ownNumber")}
            </Button>
          )}
          <Button variant="ghost" className={quietClass} onClick={() => actions.changeTab("pay")}>
            {t("setup.payOnly")}
          </Button>
          {/* On another device, or where the browser has forgotten: the passkey is still there. */}
          <Button variant="ghost" className={quietClass} onClick={actions.findWallet}>
            {t("setup.before")}
          </Button>
        </div>
        <p className="text-center text-[13px] leading-[18px] text-muted-foreground">
          {t("setup.note")}
        </p>
      </div>
    </>
  );
}

/** What can be pressed while the steps run: usually nothing. */
function Working() {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const { mine } = state;
  if (mine.kind !== "setup") return null;
  if (mine.error) return <Problem />;
  if (mine.proof) return <AskTelegram clientId={mine.proof.clientId} nonce={mine.proof.nonce} />;
  if (mine.stage === "proof") return <Checking />;
  if (mine.stage === "confirm") return <Confirm />;
  if (mine.stage === "approve" && mine.wallet?.kind === "own") {
    return (
      <Button variant="ghost" className={quietClass} onClick={actions.stopChange}>
        {t("setup.stop")}
      </Button>
    );
  }
  // Keeps the page as tall as it was, so nothing jumps while the steps tick off.
  return <div aria-hidden className="h-12" />;
}

/**
 * The one thing a person does to use their own number: say yes in Telegram.
 *
 * The app opens Telegram's window. Some browsers open none for this page, whatever their own
 * settings say: a page blocker can stand in the way. Then the button becomes a link, which the
 * browser follows by itself, and the page listens for the answer of whatever window that opens.
 */
function AskTelegram(question: { clientId: string; nonce: string }) {
  const { t } = useTranslation();
  const { actions } = useMergen();
  const language = useLanguage();
  const [problem, setProblem] = useState<
    "blocked" | "no_answer" | "inside_telegram" | "refused" | null
  >(null);
  /** No window opened for the app. From then on the person opens it, with the link. */
  const [byLink, setByLink] = useState(false);
  const link = useRef<HTMLAnchorElement>(null);
  /** From a press on the link until Telegram's page has said something. */
  const away = useRef(false);
  /** The link's menu was opened. It can open a tab too, and tells this page nothing about it. */
  const menu = useRef(false);

  const ask = async () => {
    setProblem(null);
    // The window has to open inside the press itself, or the browser blocks it.
    const answer = await askTelegram({ ...question, language });
    if (answer.ok) return actions.answerProof(answer.idToken);
    if (answer.reason === "blocked") setByLink(true);
    // Somebody who closed the window knows that they did.
    if (answer.reason !== "closed") setProblem(answer.reason);
  };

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
  }, [byLink, actions]);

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
        <Button className={primaryClass} onClick={() => void ask()}>
          {t("setup.telegram")}
        </Button>
      )}
      <Button variant="ghost" className={quietClass} onClick={() => actions.answerProof(null)}>
        {t("setup.madeUp")}
      </Button>
    </div>
  );
}

/**
 * While this device checks Telegram's answer. Nobody can tell how far it is, so the screen says
 * how long it takes and how long it has been, and makes up nothing in between.
 */
function Checking() {
  const { t } = useTranslation();
  const { actions } = useMergen();
  const [since] = useState(() => Date.now());
  const now = useNow(1000);
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-col gap-1 rounded-2xl bg-muted/60 px-4 py-3.5 text-[15px] leading-[22px]">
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
function Confirm() {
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

function Problem() {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const now = useNow(1000);
  const { mine } = state;
  if (mine.kind !== "setup" || !mine.error) return null;
  const { reason, retryUntil } = mine.error;
  const waiting = retryUntil !== null && retryUntil > now;
  const remaining = retryUntil ? clockText(t, retryUntil, now) : "";
  /** Asking again cannot help here, and a test wallet can. */
  const hopeless = reason === "passkey_unsupported";
  return (
    <div className="flex flex-col gap-3" role="alert">
      <p className="text-[15px] leading-[22px] text-pretty">
        {t(`setup.errors.${reason}`, { remaining })}
      </p>
      <div className="flex flex-col gap-1">
        <Button
          className={primaryClass}
          disabled={waiting}
          onClick={() => {
            if (!hopeless) return actions.retrySetup();
            actions.leaveSetup();
            actions.start("test", mine.source);
          }}
        >
          {t(hopeless ? "setup.quick" : "setup.retry")}
        </Button>
        {mine.how === "passkey" && !hopeless && mine.wallet === null && (
          <Button
            variant="ghost"
            className={quietClass}
            onClick={() => {
              actions.leaveSetup();
              actions.start("test", mine.source);
            }}
          >
            {t("setup.quick")}
          </Button>
        )}
        <Button variant="ghost" className={quietClass} onClick={actions.leaveSetup}>
          {t("setup.back")}
        </Button>
      </div>
    </div>
  );
}
