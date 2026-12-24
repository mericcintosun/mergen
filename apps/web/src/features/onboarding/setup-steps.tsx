/**
 * The three steps of setting up, as a list that ticks itself off. A step is ticked by a real
 * result, and the line under its title always says what is happening or what will.
 */
import { useEffect, useRef } from "react";
import { AnimatePresence, m, useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import { DrawnCheck, Spinner } from "@/components/brand";
import { textSwap } from "@/lib/motion";
import { cn } from "@/lib/utils";
import {
  setupSteps,
  type Mine,
  type NumberSource,
  type SetupStep,
  type StepState,
} from "@/state/machine";
import { isSmartAddress, type Wallet, type WalletKind } from "@/state/wallets/types";
import { useUnlockMethod, useWalletName } from "../wallets/use-names";

const STEPS: readonly SetupStep[] = ["wallet", "number", "link"];

const isSmartWallet = (wallet: Wallet) =>
  wallet.kind === "passkey" && isSmartAddress(wallet.address);

/** What the step that gets the number says, for each kind of number. */
const NUMBER_STEP = {
  demo: {
    title: "setup.steps.number.title",
    idle: "setup.steps.number.idle",
    asking: "setup.steps.number.finding",
    checking: "setup.steps.number.finding",
  },
  telegram: {
    title: "setup.steps.number.titleOwn",
    idle: "setup.steps.number.idleOwn",
    asking: "setup.steps.number.prove",
    checking: "setup.steps.number.checking",
  },
  practice: {
    title: "setup.steps.number.titlePractice",
    idle: "setup.steps.number.idlePractice",
    asking: "setup.steps.number.provePractice",
    checking: "setup.steps.number.checkingPractice",
  },
} as const satisfies Record<NumberSource, Record<string, string>>;

const numberStep = (mine: Mine) => NUMBER_STEP[mine.kind === "setup" ? mine.source : "demo"];

/** Nothing runs right now: the next thing is the person's press. */
export const waitsForPress = (mine: Mine) =>
  mine.kind === "setup" && (mine.error !== null || mine.proof !== null || mine.stage === "confirm");

/** The line under each step's title, for where things are. */
function useLines(mine: Mine, how: WalletKind, before: Wallet | null): Record<SetupStep, string> {
  const { t } = useTranslation();
  const method = useUnlockMethod();
  const nameOf = useWalletName();
  const setup = mine.kind === "setup" ? mine : null;
  const steps = setupSteps(mine, before);
  const wallet = setup?.wallet ? nameOf(setup.wallet) : "";

  const walletLine = () => {
    if (steps.wallet === "done") return t("setup.steps.wallet.done");
    if (steps.wallet === "active") {
      if (setup?.stage === "money") return t("setup.steps.wallet.money");
      if (setup?.stage === "making") return t("setup.steps.wallet.makingSmart");
      return how === "passkey"
        ? t("setup.steps.wallet.making", { method })
        : t("setup.steps.wallet.makingTest");
    }
    return t(`setup.steps.wallet.${how}`, { method, wallet });
  };
  const numberLine = () => {
    const words = numberStep(mine);
    if (steps.number === "done") return t("setup.steps.number.done");
    if (setup?.proof) return t(words.asking);
    if (steps.number !== "active") return t(words.idle);
    // Our number service is looking for a free one, or this device checks what the login said.
    // In between, the step is about to ask for the login.
    return t(setup?.source === "demo" || setup?.stage === "proof" ? words.checking : words.idle);
  };
  const linkLine = () => {
    if (steps.link !== "active") return t("setup.steps.link.idle");
    // A wallet that has closed again asks for the fingerprint once more, and a smart wallet asks
    // each time: the line says so.
    const smart = setup?.stage === "approve" && setup.wallet && isSmartWallet(setup.wallet);
    if (smart || setup?.stage === "confirm") return t("tray.sending.approvePasskey", { method });
    return setup?.stage === "approve" && setup.wallet?.kind === "own"
      ? t("setup.steps.link.approve", { wallet })
      : t("setup.steps.link.linking");
  };
  return { wallet: walletLine(), number: numberLine(), link: linkLine() };
}

function Marker({ n, state, waits }: { n: number; state: StepState; waits: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative z-[1] grid size-8 shrink-0 place-items-center rounded-full text-[14px] font-semibold transition-colors duration-300 nums",
        state === "waiting" && "bg-muted text-muted-foreground",
        state === "active" && "bg-primary text-primary-foreground",
        state === "done" && "bg-wallet-tint text-wallet-ink",
        state === "error" && "bg-danger-tint text-destructive",
      )}
    >
      {state === "active" && !waits ? (
        <Spinner className="size-4" />
      ) : state === "done" ? (
        <DrawnCheck size={16} />
      ) : state === "error" ? (
        <X className="size-4" strokeWidth={2.5} />
      ) : (
        n
      )}
    </span>
  );
}

/** `before` is a wallet that was there already: somebody came back to it without a number. */
export function SetupSteps({
  mine,
  how,
  before = null,
}: {
  mine: Mine;
  how: WalletKind;
  before?: Wallet | null;
}) {
  const { t } = useTranslation();
  const states = setupSteps(mine, before);
  const lines = useLines(mine, how, before);
  const started = mine.kind === "setup";
  const waits = waitsForPress(mine);
  const running = STEPS.find((step) => states[step] === "active");
  const runs = useRef<HTMLLIElement>(null);
  const reduce = useReducedMotion();
  // On a small phone the last step is below the edge, and nobody would see that it runs. Where a
  // step waits for the person, their buttons lie over the bottom edge and must not cover its words.
  useEffect(() => {
    if (!started || !running) return;
    runs.current?.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
  }, [started, running, waits, reduce]);
  return (
    <ol className="flex flex-col" aria-live={started ? "polite" : undefined}>
      {STEPS.map((step, i) => {
        const state = states[step];
        const last = i === STEPS.length - 1;
        return (
          <li
            key={step}
            ref={step === running ? runs : undefined}
            data-step={step}
            data-state={state}
            aria-current={state === "active" ? "step" : undefined}
            className={cn(
              "relative flex scroll-my-4 gap-4 pb-6 last:pb-0",
              waits && "scroll-mb-[88px]",
            )}
          >
            {/* The thread that joins the steps. It fills as they are done. */}
            {!last && (
              <span aria-hidden className="absolute top-8 bottom-0 left-4 w-px bg-border">
                <m.span
                  className="block h-full w-full origin-top bg-wallet"
                  initial={false}
                  animate={{ scaleY: state === "done" ? 1 : 0 }}
                  transition={{ duration: 0.35, ease: [0.32, 0.72, 0, 1] }}
                />
              </span>
            )}
            <Marker n={i + 1} state={state} waits={waits} />
            <span className="min-w-0 pt-0.5">
              <span
                className={cn(
                  "block text-[17px] leading-6 font-semibold transition-colors duration-200",
                  started && state === "waiting" && "text-muted-foreground",
                )}
              >
                {t(step === "number" ? numberStep(mine).title : `setup.steps.${step}.title`)}
              </span>
              <span className="relative block text-[15px] leading-[22px] text-pretty text-muted-foreground">
                <AnimatePresence mode="popLayout" initial={false}>
                  <m.span key={lines[step]} className="block" {...textSwap}>
                    {lines[step]}
                  </m.span>
                </AnimatePresence>
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
