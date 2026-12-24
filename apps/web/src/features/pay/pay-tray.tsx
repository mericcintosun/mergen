/**
 * The payment tray: one surface that changes shape through confirm, sending, and "Sent" or
 * another result. Every state is one plain sentence and one next step.
 *
 * Honesty rules kept in its parts:
 * - Every result that built no payment says "Nothing was sent."
 * - A payment whose outcome is unknown never says so: it points at "View on Stellar" first.
 * - Each way a wallet can stop a payment has its own sentence.
 */
import { useEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { MorphTray, type TrayTone } from "@/components/brand";
import { formatPhone } from "@/lib/format";
import { useIsDesktop } from "@/lib/use-media-query";
import type { Tray } from "@/state/machine";
import { useMergen } from "@/state/store";
import { ConfirmBody } from "./tray/confirm";
import { typed, useFromLine } from "./tray/parts";
import {
  FailedBody,
  OutcomeBody,
  ReceiptBody,
  SendingBody,
  toSelf,
  useOutcomeTitle,
} from "./tray/results";
import { TRAY_LAYOUT_ID } from "./pay-screen";

type OpenTray = Exclude<Tray, { kind: "closed" }>;

function toneOf(tray: OpenTray): TrayTone {
  if (tray.kind === "receipt") return "success";
  if (tray.kind === "failed") return "danger";
  return tray.kind === "confirm" && !tray.sure ? "caution" : "neutral";
}

/** Between states the focus moves to the new heading. */
function useHeadingFocusOn(kind: Tray["kind"]) {
  const first = useRef<string | null>(null);
  useEffect(() => {
    if (kind === "closed" || first.current === null) {
      first.current = kind === "closed" ? null : kind;
      return;
    }
    const id = window.setTimeout(() => {
      document
        .querySelector<HTMLElement>('[role="dialog"] h2[tabindex="-1"]')
        ?.focus({ preventScroll: true });
    }, 30);
    return () => window.clearTimeout(id);
  }, [kind]);
}

/**
 * After a result the next thing to press is a tab: "My number", to see the money arrive. If
 * the page was scrolled to reach "Continue", the tabs are behind the header bar by now, so the
 * page goes back to the top when the tray closes. Closing the confirm step without paying
 * leaves the page where it is.
 */
function useTopAfterResult(kind: Tray["kind"]) {
  const before = useRef(kind);
  useEffect(() => {
    const last = before.current;
    before.current = kind;
    if (kind !== "closed" || last === "closed" || last === "confirm") return;
    // After the tray has given the page back: a drawer restores the scroll position it found.
    const id = window.setTimeout(() => {
      if (window.scrollY <= 0) return;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
    }, 60);
    return () => window.clearTimeout(id);
  }, [kind]);
}

export function PayTray() {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const isDesktop = useIsDesktop();
  const fromLine = useFromLine();
  const outcomeTitle = useOutcomeTitle();
  const { tray } = state.pay;
  // While the tray closes it still shows what it showed last.
  const last = useRef<OpenTray | null>(null);
  if (tray.kind !== "closed") last.current = tray;
  const shown = last.current;

  useHeadingFocusOn(tray.kind);
  useTopAfterResult(tray.kind);
  if (!shown) return null;

  const { title, description, body } = ((): {
    title: string;
    description?: string;
    body: ReactNode;
  } => {
    switch (shown.kind) {
      case "confirm": {
        const number = formatPhone(shown.recipient.e164);
        return {
          title: shown.sure
            ? t("tray.confirm.title", { money: typed(shown.money), number })
            : t("tray.confirm.changedTitle"),
          description: shown.sure ? fromLine(shown) : undefined,
          body: <ConfirmBody tray={shown} />,
        };
      }
      case "sending": {
        const asked = shown.stage === "approve" && shown.from.kind === "own";
        return {
          title: t(asked ? "tray.sending.approveTitle" : "tray.sending.title"),
          body: <SendingBody tray={shown} />,
        };
      }
      case "receipt":
        return {
          // To the person's own number it is money that arrived, and not money sent.
          title: toSelf(state, shown)
            ? t("number.arrived", { money: typed(shown.money) })
            : t("tray.receipt.title"),
          description: fromLine(shown),
          body: <ReceiptBody tray={shown} />,
        };
      case "failed":
        return {
          title: t(shown.unknown ? "tray.failed.unknownTitle" : "tray.failed.title"),
          body: <FailedBody tray={shown} />,
        };
      case "outcome":
        return { title: outcomeTitle(shown), body: <OutcomeBody tray={shown} /> };
    }
  })();

  return (
    <MorphTray
      open={tray.kind !== "closed"}
      onOpenChange={(open) => {
        if (!open) actions.closeTray();
      }}
      tone={toneOf(shown)}
      title={title}
      description={description}
      dismissible={tray.kind !== "sending"}
      layoutId={isDesktop ? TRAY_LAYOUT_ID : undefined}
    >
      {body}
    </MorphTray>
  );
}
