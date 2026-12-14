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
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { AnimatePresence, m } from "motion/react";
import { CircleCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NumberCard, SlideToConfirm, Spinner, type NumberCardState } from "@/components/mergen";
import { enter, exit, textSwap } from "@/lib/motion";
import { claimLine, claimOf, type Mine, type Reader } from "@/state/machine";
import { useMergen } from "@/state/store";
import { primaryClass, quietClass } from "../parts";
import { clockText, expiresText, useNow } from "../shared";
import { Incoming } from "./incoming";
import { LinkRow } from "./link-row";
import { OwnWalletTray } from "./own-wallet";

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

export function MineScreen() {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const now = useNow();
  const { mine } = state;
  const [choosing, setChoosing] = useState(false);
  // The person's wallet agreed and linking has started: the card takes over from the tray.
  if (choosing && mine.kind !== "take") setChoosing(false);
  const claim = claimOf(mine);

  let cardBody: ReactNode = null;
  if (mine.kind === "claiming") {
    cardBody = <ClaimingLine />;
  } else if (claim) {
    cardBody = (
      <LinkRow
        claimKey={claim.record.claimedAt}
        revoked={mine.kind === "revoked"}
        wallet={claim.wallet?.name ?? null}
      />
    );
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
          {mine.kind === "take" && (
            <Take
              onOwnWallet={() => {
                setChoosing(true);
                actions.findWallets();
              }}
            />
          )}
          {mine.kind === "claiming" && (mine.error ? <ClaimError /> : <StopOwner />)}
          {(mine.kind === "claimed" || mine.kind === "revoking") && <Claimed />}
          {mine.kind === "revoked" && <Revoked readers={mine.readers} />}
        </m.div>
      </AnimatePresence>
      <OwnWalletTray open={choosing} onClose={() => setChoosing(false)} />
    </div>
  );
}

function ClaimingLine() {
  const { t } = useTranslation();
  const { state } = useMergen();
  if (state.mine.kind !== "claiming" || state.mine.error) return null;
  const line = claimLine(state);
  const wallet = state.mine.wallet?.name ?? "";
  return (
    <p
      role="status"
      className="flex h-9 items-center gap-2.5 text-[15px] leading-[22px] text-muted-foreground"
    >
      <Spinner className="size-4 shrink-0" />
      <span className="relative inline-grid">
        <AnimatePresence mode="popLayout" initial={false}>
          <m.span key={line} className="col-start-1 row-start-1" {...textSwap}>
            {t(`claiming.${line}`, { wallet })}
          </m.span>
        </AnimatePresence>
      </span>
    </p>
  );
}

function Take({ onOwnWallet }: { onOwnWallet: () => void }) {
  const { t } = useTranslation();
  const { actions } = useMergen();
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="flex w-full flex-col gap-1">
        <Button className={primaryClass} onClick={actions.takeNumber}>
          {t("mine.take")}
        </Button>
        <Button variant="ghost" aria-haspopup="dialog" className={quietClass} onClick={onOwnWallet}>
          {t("mine.own")}
        </Button>
      </div>
      <p className="text-center text-[13px] leading-[18px] text-muted-foreground">
        {t("mine.helper")}
      </p>
    </div>
  );
}

/** A way out while the person's own wallet is being asked. Nothing has been sent yet. */
function StopOwner() {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const { mine } = state;
  if ((mine.kind !== "claiming" && mine.kind !== "revoking") || mine.stage !== "approve") {
    return null;
  }
  return (
    <Button variant="ghost" className={quietClass} onClick={actions.stopOwner}>
      {t(mine.kind === "claiming" ? "claiming.stop" : "revoke.stop")}
    </Button>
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
      <div className="flex flex-col gap-1">
        <Button className={primaryClass} disabled={waiting} onClick={actions.retryClaim}>
          {t("claiming.retry")}
        </Button>
        {state.mine.wallet && (
          <Button variant="ghost" className={quietClass} onClick={actions.leaveClaim}>
            {t("claiming.back")}
          </Button>
        )}
      </div>
    </div>
  );
}

function Claimed() {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const { mine } = state;
  const revoking = mine.kind === "revoking";
  const revokeError = mine.kind === "claimed" ? mine.revokeError : null;
  const asking = mine.kind === "revoking" && mine.stage === "approve" ? mine.claim.wallet : null;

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
        {revokeError && (
          <p role="alert" className="text-center text-[15px] leading-[22px] text-destructive">
            {t(`revoke.errors.${revokeError}`)}
          </p>
        )}
        {revoking ? (
          <>
            <div
              role="status"
              className="flex h-14 items-center justify-center gap-2 rounded-full bg-muted text-[15px] font-medium text-muted-foreground"
            >
              <Spinner className="size-4" />
              {asking ? t("revoke.approve", { wallet: asking.name }) : t("revoke.revoking")}
            </div>
            <StopOwner />
          </>
        ) : (
          <SlideToConfirm
            key={revokeError ? "again" : "first"}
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
