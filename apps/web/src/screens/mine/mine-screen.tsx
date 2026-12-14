/**
 * My number: get a demo number, get paid, and unlink it. One number card
 * stays mounted through every state, so the number that is dealt, owned and
 * unlinked reads as one object. Each state shows one idea and one primary
 * button, in plain words.
 *
 * Honesty: where the link is kept depends on the build (lib/link-store.ts): the
 * Stellar test network, or the local demo service. "About this demo" in the
 * menu says which, in plain words; the screens never claim otherwise.
 */
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { AnimatePresence, m } from "motion/react";
import { CircleCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NumberCard, SlideToConfirm, Spinner, type NumberCardState } from "@/components/mergen";
import { enter, exit, textSwap } from "@/lib/motion";
import { claimOf, claimSteps, type Mine, type Reader, type State } from "@/state/machine";
import { useMergen } from "@/state/store";
import { primaryClass } from "../parts";
import { clockText, expiresText, useNow } from "../shared";
import { Incoming } from "./incoming";
import { LinkRow } from "./link-row";

const fade = {
  initial: { opacity: 0, y: 6 },
  animate: { opacity: 1, y: 0, transition: enter },
  exit: { opacity: 0, transition: exit },
};

function cardState(mine: Mine): NumberCardState {
  switch (mine.kind) {
    case "take":
      return "placeholder";
    case "claiming":
      return "dealing";
    case "revoked":
      return "revoked";
    default:
      return "owned";
  }
}

/** The one line that changes while a number is being linked. */
function claimingLine(state: State): "wallet" | "money" | "linking" {
  const [keys, funding] = claimSteps(state);
  if (keys?.state === "active" || keys?.state === "pending") return "wallet";
  if (funding?.state === "active" || funding?.state === "pending") return "money";
  return "linking";
}

export function MineScreen() {
  const { t } = useTranslation();
  const { state } = useMergen();
  const now = useNow();
  const { mine } = state;
  const claim = claimOf(mine);

  let cardBody: ReactNode = null;
  if (mine.kind === "claiming") {
    cardBody = <ClaimingLine />;
  } else if (claim) {
    cardBody = <LinkRow claimKey={claim.record.claimedAt} revoked={mine.kind === "revoked"} />;
  }

  const footer =
    claim && mine.kind !== "revoked" ? (
      <p className="text-[13px] leading-[18px] text-muted-foreground nums">
        {expiresText(t, claim.record.expiresAt, now)}
      </p>
    ) : null;

  const phase = mine.kind === "revoking" ? "claimed" : mine.kind;

  return (
    <div className="flex flex-col gap-6">
      <h1 className="sr-only">{t("mine.title")}</h1>
      <NumberCard e164={claim?.number ?? null} state={cardState(mine)} footer={footer}>
        {cardBody}
      </NumberCard>

      <AnimatePresence mode="popLayout" initial={false}>
        <m.div key={phase} {...fade} className="flex flex-col gap-6">
          {mine.kind === "take" && <Take />}
          {mine.kind === "claiming" && <ClaimError />}
          {(mine.kind === "claimed" || mine.kind === "revoking") && <Claimed />}
          {mine.kind === "revoked" && <Revoked readers={mine.readers} />}
        </m.div>
      </AnimatePresence>
    </div>
  );
}

function ClaimingLine() {
  const { t } = useTranslation();
  const { state } = useMergen();
  if (state.mine.kind !== "claiming") return null;
  if (state.mine.error) return null;
  const line = claimingLine(state);
  return (
    <p
      role="status"
      className="flex h-9 items-center gap-2.5 text-[15px] leading-[22px] text-muted-foreground"
    >
      <Spinner className="size-4 shrink-0" />
      <span className="relative inline-grid">
        <AnimatePresence mode="popLayout" initial={false}>
          <m.span key={line} className="col-start-1 row-start-1" {...textSwap}>
            {t(`claiming.${line}`)}
          </m.span>
        </AnimatePresence>
      </span>
    </p>
  );
}

function Take() {
  const { t } = useTranslation();
  const { actions } = useMergen();
  return (
    <div className="flex flex-col items-center gap-3">
      <Button className={primaryClass} onClick={actions.takeNumber}>
        {t("mine.take")}
      </Button>
      <p className="text-center text-[13px] leading-[18px] text-muted-foreground">
        {t("mine.helper")}
      </p>
    </div>
  );
}

function ClaimError() {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const now = useNow(1000);
  if (state.mine.kind !== "claiming" || !state.mine.error) return null;
  const err = state.mine.error;
  const waitUntil = err.step === "writing" ? err.retryUntil : null;
  const waiting = waitUntil !== null && waitUntil > now;
  const text =
    err.step === "funding"
      ? t("claiming.errors.money")
      : t(`claiming.errors.${err.reason}`, {
          remaining: waitUntil ? clockText(t, waitUntil, now) : "",
        });
  return (
    <div className="flex flex-col gap-3" role="alert">
      <p className="text-center text-[15px] leading-[22px] text-pretty">{text}</p>
      <Button className={primaryClass} disabled={waiting} onClick={actions.retryClaim}>
        {t("claiming.retry")}
      </Button>
    </div>
  );
}

function Claimed() {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const revoking = state.mine.kind === "revoking";
  const revokeFailed = state.mine.kind === "claimed" && state.mine.revokeFailed;
  const revokeUnknown = state.mine.kind === "claimed" && state.mine.revokeUnknown === true;

  return (
    <>
      <div className="flex flex-col gap-3">
        <p className="text-center text-[15px] leading-[22px] text-pretty">{t("getPaid.anyone")}</p>
        <Button className={primaryClass} disabled={revoking} onClick={actions.payOwnNumber}>
          {t("getPaid.payWithTest")}
        </Button>
      </div>

      <Incoming />

      <section className="flex flex-col gap-3" aria-label={t("revoke.slide")}>
        {revokeFailed && (
          <p role="alert" className="text-center text-[15px] leading-[22px] text-destructive">
            {t(revokeUnknown ? "revoke.unknown" : "revoke.failed")}
          </p>
        )}
        {revoking ? (
          <div className="flex h-14 items-center justify-center gap-2 rounded-full bg-muted text-[15px] font-medium text-muted-foreground">
            <Spinner className="size-4" />
            {t("revoke.revoking")}
          </div>
        ) : (
          <SlideToConfirm
            key={revokeFailed ? "again" : "first"}
            label={t("revoke.slide")}
            tone="destructive"
            keyboardConfirm={{
              title: t("revoke.keyboardTitle"),
              body: t("revoke.keyboardBody"),
              confirm: t("revoke.confirm"),
              cancel: t("revoke.cancel"),
            }}
            onConfirm={actions.revoke}
          />
        )}
      </section>
    </>
  );
}

/** One quiet line from the real lookups that ran after unlinking. */
function checkLine(readers: Reader[]): "checking" | "checked" | "stillFound" | "couldNotCheck" {
  if (readers.length === 0 || readers.some((r) => r.status === "checking")) return "checking";
  if (readers.some((r) => r.status === "found")) return "stillFound";
  if (readers.every((r) => r.status === "not-found")) return "checked";
  return "couldNotCheck";
}

function Revoked({ readers }: { readers: Reader[] }) {
  const { t } = useTranslation();
  const { actions } = useMergen();
  const line = checkLine(readers);
  return (
    <>
      <div className="flex flex-col items-center gap-1.5 text-center">
        <p className="text-[17px] leading-6 font-semibold text-pretty" role="status">
          {t("revoked.title")}
        </p>
        <p
          aria-live="polite"
          data-testid="unlink-check"
          className="flex h-5 items-center gap-1.5 text-[13px] leading-[18px] text-muted-foreground"
        >
          {line === "checking" && <Spinner className="size-3.5" />}
          {line === "checked" && <CircleCheck className="size-3.5" aria-hidden />}
          {t(`revoked.${line}`)}
        </p>
      </div>
      <Button className={primaryClass} onClick={actions.payAgain}>
        {t("revoked.payAgain")}
      </Button>
    </>
  );
}
