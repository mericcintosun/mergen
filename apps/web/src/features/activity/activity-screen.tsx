/**
 * Activity: the payments that repeat, and what happened in this visit, newest first: money sent
 * and received, numbers linked, kept for longer, moved and turned off, the payment that Stellar
 * stopped after a change of wallets, and monthly payments that were stopped. Every row is one plain sentence, the note when the payment had one, and when it
 * happened. Each also links to its page on a Stellar explorer.
 *
 * Honesty: the list is the reducer's `activity`, built only from real
 * results. It lives in memory like everything else, so the footnote says it
 * clears when the page is closed. A note is someone's own words and is shown
 * as plain text only (see NoteText).
 */
import { useTranslation } from "react-i18next";
import { AnimatePresence, m } from "motion/react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Ban,
  CircleDashed,
  ArrowLeftRight,
  CalendarSync,
  CalendarX2,
  Link2,
  Unlink2,
  type LucideIcon,
} from "lucide-react";
import type { TFunction } from "i18next";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/brand";
import { formatPhone } from "@/lib/format";
import { listEntry } from "@/lib/motion";
import { cn } from "@/lib/utils";
import type { ActivityItem } from "@/state/machine";
import { formatMoney } from "@/state/money";
import { useMergen } from "@/state/store";
import { NoteText, ViewOnStellar, primaryClass } from "@/features/shared/parts";
import { agoText, useNow } from "@/features/shared/clock";
import { Orders } from "./orders";

/** Pine for money into the wallet, clay for the number, quiet ink for the rest. */
const LOOK: Record<ActivityItem["kind"], { icon: LucideIcon; tone: string }> = {
  received: { icon: ArrowDownLeft, tone: "text-wallet-ink" },
  sent: { icon: ArrowUpRight, tone: "text-foreground" },
  unconfirmed: { icon: CircleDashed, tone: "text-muted-foreground" },
  linked: { icon: Link2, tone: "text-number-ink" },
  kept: { icon: CalendarSync, tone: "text-number-ink" },
  moved: { icon: ArrowLeftRight, tone: "text-number-ink" },
  refused: { icon: Ban, tone: "text-foreground" },
  unlinked: { icon: Unlink2, tone: "text-muted-foreground" },
  stopped: { icon: CalendarX2, tone: "text-muted-foreground" },
};

/** The row's one sentence, for example "Sent $5 to +44 7700 900 100". */
function sentence(t: TFunction, item: ActivityItem): string {
  switch (item.kind) {
    case "received":
      return t("activity.received", { money: formatMoney(item.amount, item.currency) });
    case "sent":
      return t("activity.sent", {
        money: formatMoney(item.money.dollars, "USDC"),
        number: formatPhone(item.number),
      });
    case "unconfirmed":
      return t("activity.unconfirmed", {
        money: formatMoney(item.money.dollars, "USDC"),
        number: formatPhone(item.number),
      });
    case "linked":
      return t("activity.linked", { number: formatPhone(item.number) });
    case "kept":
      return t("activity.kept", { number: formatPhone(item.number) });
    case "moved":
      return t("activity.moved", { number: formatPhone(item.number) });
    case "refused":
      return t("activity.refused", { money: formatMoney(item.dollars, "USDC") });
    case "unlinked":
      return t("activity.unlinked", { number: formatPhone(item.number) });
    case "stopped":
      return t("activity.stopped", { money: formatMoney(item.amount, item.currency) });
  }
}

function Row({ item, now }: { item: ActivityItem; now: number }) {
  const { t } = useTranslation();
  const { icon: Icon, tone } = LOOK[item.kind];
  const what = sentence(t, item);
  const when = agoText(t, new Date(item.at).toISOString(), now);
  const note = "note" in item ? item.note : null;
  const href = "href" in item ? item.href : null;

  return (
    <m.li
      layout
      {...listEntry}
      data-kind={item.kind}
      className="flex gap-3 border-b border-border px-5 py-3.5 last:border-b-0"
    >
      <Icon aria-hidden className={cn("mt-[3px] size-4 shrink-0", tone)} strokeWidth={2} />
      <div className="flex min-w-0 flex-1 flex-col">
        <p className="text-[15px] leading-[22px] font-medium text-pretty">{what}</p>
        {note && (
          <p className="text-[14px] leading-5 text-foreground">
            <span className="sr-only">{t("note.label")}: </span>
            <NoteText note={note} />
          </p>
        )}
        {/* The link is 44 px tall to tap, but takes one line of the row: it reaches into the padding. */}
        <div className="flex h-5 items-center justify-between gap-3">
          <span className="text-[13px] leading-[18px] text-muted-foreground">{when}</span>
          {href && (
            <ViewOnStellar
              href={href}
              label={t("activity.viewLabel", { what, when })}
              className="-mr-2 text-[13px]"
            />
          )}
        </div>
      </div>
    </m.li>
  );
}

/**
 * A wallet of this device that is not open yet, after a reload on this tab: what arrived shows
 * once it is open, so the empty list says so and opens it with the button of "Welcome back".
 */
function OpenToSee() {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const { mine } = state;
  if (mine.kind !== "locked") return null;
  return (
    <section className="flex flex-col gap-4 rounded-[20px] bg-card px-5 py-5 shadow-card">
      <p className="text-[17px] leading-6 font-semibold text-pretty">
        {t("activity.empty.locked")}
      </p>
      {mine.error && (
        <p role="alert" className="text-[15px] leading-[22px] text-pretty">
          {t(`open.errors.${!mine.known && mine.error === "not_found" ? "none" : mine.error}`)}
        </p>
      )}
      <Button className={primaryClass} disabled={mine.opening} onClick={actions.openWallet}>
        {mine.opening && <Spinner className="size-4" />}
        {t(mine.opening ? "open.opening" : "open.action")}
      </Button>
    </section>
  );
}

export default function ActivityScreen() {
  const { t } = useTranslation();
  const { state } = useMergen();
  const now = useNow(15_000);
  const items = state.activity;

  return (
    <div className="flex flex-col gap-3">
      <h1 className="sr-only">{t("activity.title")}</h1>
      <Orders />
      {/* The row of a monthly payment goes with the button that stopped it. What came of the press
          is a new row further down, so whoever listens is told here. */}
      <p role="status" className="sr-only">
        {/* Two of the same amount have the same words: the key makes the second one news. */}
        {items[0]?.kind === "stopped" && <span key={items[0].id}>{sentence(t, items[0])}</span>}
      </p>

      {items.length === 0 && state.mine.kind === "locked" ? (
        <OpenToSee />
      ) : items.length === 0 ? (
        <section className="flex flex-col gap-1 rounded-[20px] bg-card px-5 py-5 shadow-card">
          <p className="text-[17px] leading-6 font-semibold">{t("activity.empty.title")}</p>
          <p className="text-[15px] leading-[22px] text-pretty text-muted-foreground">
            {t("activity.empty.body")}
          </p>
        </section>
      ) : (
        <ul
          aria-label={t("activity.title")}
          className="flex flex-col rounded-[20px] bg-card shadow-card"
        >
          <AnimatePresence initial={false}>
            {items.map((item) => (
              <Row key={item.id} item={item} now={now} />
            ))}
          </AnimatePresence>
        </ul>
      )}

      <p className="px-1 text-[13px] leading-[18px] text-pretty text-muted-foreground">
        {t("activity.footnote")}
      </p>
    </div>
  );
}
