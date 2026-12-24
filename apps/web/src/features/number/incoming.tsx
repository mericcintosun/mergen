/**
 * Money received by this number, newest first. New rows slide in at the top
 * and the total rolls: dollars and XLM are added up apart, and shown once some
 * arrived. Plain rows: the amount, the payer's note when there is one (plain
 * text, see NoteText) and when it arrived.
 */
import { useTranslation } from "react-i18next";
import { AnimatePresence, m } from "motion/react";
import { AnimatedNumber } from "@/components/brand";
import { listEntry } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { incomingTotals } from "@/state/machine";
import { MONEY_FORMAT, formatMoney } from "@/state/money";
import { useMergen } from "@/state/store";
import { Label, NoteText } from "@/features/shared/parts";
import { agoText, useNow } from "@/features/shared/clock";

export function Incoming({ className }: { className?: string }) {
  const { t } = useTranslation();
  const { state } = useMergen();
  const now = useNow(15_000);
  const { items, watcher } = state.incoming;
  const totals = incomingTotals(state);

  return (
    <section
      aria-labelledby="received-title"
      className={cn("flex flex-col rounded-[20px] bg-card shadow-card", className)}
    >
      <div className="flex items-baseline justify-between gap-3 px-5 pt-4 pb-3">
        <h2 id="received-title">
          <Label>{t("number.receivedTitle")}</Label>
        </h2>
        <span className="flex items-baseline gap-2.5">
          {totals.map(({ currency, amount }, i) => (
            <span key={currency} className="flex items-baseline gap-1.5">
              {i > 0 && <span className="mr-1 text-[13px] text-muted-foreground">+</span>}
              <AnimatedNumber
                value={amount}
                format={MONEY_FORMAT[currency]}
                className="font-mono text-[22px] leading-7 font-medium tracking-[-0.01em]"
              />
              {currency === "XLM" && (
                <span className="text-[13px] font-medium text-muted-foreground">XLM</span>
              )}
            </span>
          ))}
        </span>
      </div>

      {items.length === 0 ? (
        <p className="border-t border-border px-5 py-3.5 text-[14px] leading-5 text-muted-foreground">
          {watcher === "offline" ? t("number.offline") : t("number.nothingYet")}
        </p>
      ) : (
        // The line under the number says to whoever listens that money arrived.
        <ul className="flex flex-col border-t border-border">
          <AnimatePresence initial={false}>
            {items.map((item) => (
              <m.li
                key={item.id}
                layout
                {...listEntry}
                className="flex items-baseline justify-between gap-3 border-b border-border px-5 py-3 text-[14px] leading-5 last:border-b-0"
              >
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="font-mono font-medium text-wallet-ink nums">
                    {t("number.plus", { money: formatMoney(item.amount, item.currency) })}
                  </span>
                  {item.note && (
                    <span className="text-foreground">
                      <span className="sr-only">{t("note.label")}: </span>
                      <NoteText note={item.note} />
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-muted-foreground">{agoText(t, item.at, now)}</span>
              </m.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
      {items.length > 0 && watcher === "offline" && (
        <p className="border-t border-border px-5 py-3 text-[13px] leading-[18px] text-muted-foreground">
          {t("number.offline")}
        </p>
      )}
    </section>
  );
}
