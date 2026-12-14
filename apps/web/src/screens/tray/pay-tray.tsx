/**
 * The payment tray: one surface that changes shape through confirm, sending,
 * and "Sent" or another result. Every state is one plain sentence and one
 * next step.
 *
 * Honesty rules kept here:
 * - Every result that built no payment says "Nothing was sent."
 * - A payment whose outcome is unknown never says "Nothing was sent": it
 *   points at "View on Stellar" first.
 * - A number linked under 7 days gets one amber line on the confirm.
 * - A payment from the person's own wallet says so, names the wallet by its
 *   name only, and waits for the wallet's real answer. Each way it can stop has
 *   its own sentence.
 */
import { useEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ArrowUpRight, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DrawnCheck, HoldToConfirm, MorphTray, Spinner, type TrayTone } from "@/components/mergen";
import { config } from "@/lib/config";
import { formatPhone } from "@/lib/format";
import { useIsDesktop } from "@/lib/use-media-query";
import type { SendFailure, Tray } from "@/state/machine";
import { formatMoney } from "@/state/money";
import { useMergen } from "@/state/store";
import { NoteText, ViewOnStellar, primaryClass, quietClass } from "../parts";
import { agoText, clockText, useNow } from "../shared";
import { TRAY_LAYOUT_ID } from "../pay/pay-screen";

type OpenTray = Exclude<Tray, { kind: "closed" }>;

/** After these the person's wallet cannot pay as it is: the next step is our test wallet. */
const TEST_WALLET_NEXT: ReadonlySet<SendFailure> = new Set(["no_funds", "not_enough", "changed"]);
/** After these the same payment can still be made in XLM. */
const XLM_NEXT: ReadonlySet<SendFailure> = new Set(["no_line", "no_dollars"]);

function trayTone(tray: OpenTray): TrayTone {
  switch (tray.kind) {
    case "receipt":
      return "success";
    case "failed":
      return "danger";
    default:
      return "neutral";
  }
}

/** The note that travels with this payment, under its own small label. */
function TrayNote({ note }: { note: string }) {
  const { t } = useTranslation();
  return (
    <p className="flex flex-col gap-0.5 rounded-xl bg-muted/70 px-3.5 py-2.5">
      <span className="text-[13px] leading-[18px] font-medium text-muted-foreground">
        {t("note.label")}
      </span>
      <NoteText note={note} className="text-[15px] leading-[22px]" />
    </p>
  );
}

function Sentence({ children, strong = false }: { children: ReactNode; strong?: boolean }) {
  return (
    <p
      className={
        strong
          ? "text-[17px] leading-6 font-semibold text-pretty"
          : "text-[15px] leading-[22px] text-pretty"
      }
    >
      {children}
    </p>
  );
}

export function PayTray() {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const isDesktop = useIsDesktop();
  const now = useNow(1000);
  const tray = state.pay.tray;
  const last = useRef<OpenTray | null>(null);
  if (tray.kind !== "closed") last.current = tray;
  const shown = last.current;
  const open = tray.kind !== "closed";

  // Between states focus moves to the new heading.
  const kind = tray.kind;
  const firstKind = useRef<string | null>(null);
  useEffect(() => {
    if (kind === "closed") {
      firstKind.current = null;
      return;
    }
    if (firstKind.current === null) {
      firstKind.current = kind;
      return;
    }
    const id = window.setTimeout(() => {
      document
        .querySelector<HTMLElement>('[role="dialog"] h2[tabindex="-1"]')
        ?.focus({ preventScroll: true });
    }, 30);
    return () => window.clearTimeout(id);
  }, [kind]);

  // After a result (sent, or nothing to send to) the next thing to press is a tab: "My
  // number", to see the money arrive. If the page was scrolled to reach "Review", the tabs
  // are behind the header bar by now, so the page goes back to the top when the tray
  // closes. Closing the confirm step without paying leaves the page where it is.
  const kindBefore = useRef(kind);
  useEffect(() => {
    const before = kindBefore.current;
    kindBefore.current = kind;
    if (kind !== "closed" || before === "closed" || before === "confirm") return;
    // After the tray has given the page back: a drawer restores the scroll position it found.
    const id = window.setTimeout(() => {
      if (window.scrollY <= 0) return;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
    }, 60);
    return () => window.clearTimeout(id);
  }, [kind]);

  if (!shown) return null;

  const money = "currency" in shown ? formatMoney(shown.amount, shown.currency) : "";
  let title = "";
  let description: string | undefined;
  let body: ReactNode = null;
  const close = (
    <Button variant="ghost" className={quietClass} onClick={actions.cancel}>
      {t("tray.close")}
    </Button>
  );

  switch (shown.kind) {
    case "confirm": {
      const r = shown.recipient;
      title = t("tray.confirm.title", { money, number: formatPhone(r.e164) });
      description = shown.wallet
        ? t("tray.confirm.fromOwn", { wallet: shown.wallet.name })
        : t("tray.confirm.fromTest");
      body = (
        <div className="flex flex-col gap-4">
          {shown.isNew && (
            <p className="flex gap-2.5 rounded-xl bg-caution-tint px-3.5 py-3 text-[14px] leading-5 text-pretty text-caution">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              {t("tray.confirm.isNew", { ago: agoText(t, r.record.ownerSince, now) })}
            </p>
          )}
          {shown.note && <TrayNote note={shown.note} />}
          <div className="flex flex-col gap-2">
            <HoldToConfirm
              label={t("tray.confirm.hold")}
              holdingLabel={t("tray.confirm.holding")}
              description={t("tray.confirm.holdDescription", { money })}
              onConfirm={actions.confirmSend}
            />
            <Button variant="ghost" className={quietClass} onClick={actions.cancel}>
              {t("tray.confirm.cancel")}
            </Button>
          </div>
        </div>
      );
      break;
    }

    case "sending": {
      if (shown.stage === "approve") {
        // The person's wallet has been asked. Nothing moves until it answers.
        title = t("tray.sending.approveTitle");
        body = (
          <div className="flex flex-col gap-4">
            <div className="flex items-start gap-3 pb-1">
              <Spinner className="mt-0.5 size-5 shrink-0" />
              <Sentence>{t("tray.sending.approve")}</Sentence>
            </div>
            <Button variant="ghost" className={quietClass} onClick={actions.stopWaiting}>
              {t("tray.sending.stop")}
            </Button>
          </div>
        );
        break;
      }
      title = t("tray.sending.title");
      body = (
        <div className="flex min-h-[104px] items-start gap-3">
          <Spinner className="mt-0.5 size-5 shrink-0" />
          <Sentence>
            {t("tray.sending.body", { money, number: formatPhone(shown.recipient.e164) })}
          </Sentence>
        </div>
      );
      break;
    }

    case "receipt": {
      title = t("tray.receipt.title");
      if (shown.wallet) description = t("tray.confirm.fromOwn", { wallet: shown.wallet.name });
      body = (
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-wallet-tint text-wallet-ink">
              <DrawnCheck size={20} delay={0.1} />
            </span>
            <Sentence strong>
              {t("tray.receipt.sent", { money, number: formatPhone(shown.recipient.e164) })}
            </Sentence>
          </div>
          {shown.note && <TrayNote note={shown.note} />}
          <div className="flex flex-col gap-1 pt-1">
            <Button className={primaryClass} onClick={actions.done}>
              {t("tray.receipt.done")}
            </Button>
            <ViewOnStellar href={shown.href} className="self-center" />
          </div>
        </div>
      );
      break;
    }

    case "failed": {
      // Where to look when the answer never came back. For our test wallet: its page, with
      // what it sent. For the person's wallet: the payment's own page, so that the link
      // does not carry their address.
      const checkHref = shown.wallet
        ? shown.href
        : state.guest.payer
          ? `${config.explorerUrl.replace(/\/+$/, "")}/account/${state.guest.payer}`
          : null;
      if (shown.unknown) {
        title = t("tray.failed.unknownTitle");
        body = (
          <div className="flex flex-col gap-4">
            <Sentence>{t("tray.failed.unknown")}</Sentence>
            <div className="flex flex-col gap-2 pt-1">
              {checkHref ? (
                <>
                  <Button asChild className={primaryClass}>
                    <a href={checkHref} target="_blank" rel="noreferrer noopener">
                      {t("tray.receipt.view")}
                      <ArrowUpRight aria-hidden />
                    </a>
                  </Button>
                  <Button variant="outline" className={quietClass} onClick={actions.retrySend}>
                    {t("tray.failed.retry")}
                  </Button>
                </>
              ) : (
                <Button className={primaryClass} onClick={actions.retrySend}>
                  {t("tray.failed.retry")}
                </Button>
              )}
            </div>
          </div>
        );
      } else {
        const useTest = shown.wallet !== null && TEST_WALLET_NEXT.has(shown.reason);
        title = t("tray.failed.title");
        body = (
          <div className="flex flex-col gap-4">
            <Sentence>
              {shown.reason === "refused"
                ? t("tray.failed.body")
                : t(`tray.failed.reasons.${shown.reason}`)}
            </Sentence>
            <div className="flex flex-col gap-2 pt-1">
              {useTest ? (
                <Button className={primaryClass} onClick={actions.payFromTestWallet}>
                  {t("tray.failed.useTest")}
                </Button>
              ) : XLM_NEXT.has(shown.reason) ? (
                <Button className={primaryClass} onClick={actions.payInXlm}>
                  {t("tray.failed.useXlm")}
                </Button>
              ) : (
                <Button className={primaryClass} onClick={actions.retrySend}>
                  {t("tray.failed.retry")}
                </Button>
              )}
              {close}
            </div>
          </div>
        );
      }
      break;
    }

    case "outcome": {
      const o = shown.outcome;
      if (o === "none") {
        title = t("tray.outcome.none.title");
        body = (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <Sentence>{t("tray.outcome.none.body")}</Sentence>
              {shown.afterRevoke && (
                <p className="text-[15px] leading-[22px] text-pretty text-muted-foreground">
                  {t("tray.outcome.none.afterRevoke")}
                </p>
              )}
            </div>
            <Button className={primaryClass} onClick={actions.done}>
              {t("tray.outcome.none.action")}
            </Button>
          </div>
        );
      } else {
        const keyMap = {
          expired: "expired",
          conflict: "conflict",
          rate_limited: "rateLimited",
          unavailable: "unavailable",
          moved: "moved",
        } as const;
        const k = keyMap[o];
        const waitMs = shown.retryUntil ? shown.retryUntil - now : 0;
        title = t(`tray.outcome.${k}.title`);
        const text =
          o === "rate_limited"
            ? t("tray.outcome.rateLimited.body", {
                remaining: shown.retryUntil ? clockText(t, shown.retryUntil, now) : "",
              })
            : t(`tray.outcome.${k === "rateLimited" ? "unavailable" : k}.body`);
        const retry = o === "rate_limited" || o === "unavailable" || o === "moved";
        body = (
          <div className="flex flex-col gap-4">
            <Sentence>{text}</Sentence>
            <div className="flex flex-col gap-2 pt-1">
              <Button
                className={primaryClass}
                disabled={o === "rate_limited" && waitMs > 0}
                onClick={retry ? actions.retryLookup : actions.payDifferentNumber}
              >
                {t(`tray.outcome.${k}.action`)}
              </Button>
              {close}
            </div>
          </div>
        );
      }
      break;
    }
  }

  return (
    <MorphTray
      open={open}
      onOpenChange={(o) => {
        if (!o) actions.cancel();
      }}
      tone={trayTone(shown)}
      title={title}
      description={description}
      dismissible={tray.kind !== "sending"}
      layoutId={isDesktop ? TRAY_LAYOUT_ID : undefined}
    >
      {body}
    </MorphTray>
  );
}
