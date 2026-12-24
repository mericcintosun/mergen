/**
 * Payments that repeat, with a way to stop each one. The money stays in the person's wallet
 * until each payment is made, so stopping takes effect at once.
 *
 * A payment needs the number to be linked on its day, and the money in the wallet. When that
 * will not be so, or is not so now, the row says it and what helps.
 */
import { useTranslation } from "react-i18next";
import { AnimatePresence, m } from "motion/react";
import { Pictures } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { formatPhone } from "@/lib/format";
import { listEntry } from "@/lib/motion";
import { outlookOf, payersBalance, type StandingOrder } from "@/state/machine";
import { formatMoney } from "@/state/money";
import { useMergen } from "@/state/store";
import { dayText, useNow } from "../shared/clock";
import { outlookText } from "../shared/outlook";

function Row({ order, now }: { order: StandingOrder; now: number }) {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const money = formatMoney(order.amount, order.currency);
  const { at, due, left, note } = outlookOf(order, now, payersBalance(state));
  // One at a time: the wallet asks for the next approval once Stellar has the one before it.
  const wait = state.orders.some(({ stopping }) => stopping);
  return (
    <m.li
      layout
      {...listEntry}
      className="flex items-center gap-3 border-b border-border px-5 py-3.5 last:border-b-0"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <p className="text-[15px] leading-[22px] font-medium text-pretty">
          {order.number
            ? t("orders.to", { money, number: formatPhone(order.number) })
            : t("orders.toSomeone", { money })}
        </p>
        <Pictures mark={order.mark} className="[&>span]:size-7 [&>span]:text-[15px]" />
        {left > 0 && (
          <p className="text-[13px] leading-[18px] text-muted-foreground">
            {t(due ? "orders.due" : "orders.next", { date: dayText(at) })} ·{" "}
            {t("orders.left", { left })}
          </p>
        )}
        {note && <p className="text-[13px] leading-[18px] text-pretty">{outlookText(t, note)}</p>}
        {order.notStopped && (
          <p role="alert" className="text-[13px] leading-[18px] text-pretty text-destructive">
            {t("orders.notStopped")}
          </p>
        )}
      </div>
      <Button
        variant="outline"
        disabled={wait}
        onClick={() => actions.stopOrder(order.id)}
        className="h-10 shrink-0 rounded-xl px-4"
      >
        {t(order.stopping ? "orders.stopping" : "orders.stop")}
      </Button>
    </m.li>
  );
}

export function Orders() {
  const { t } = useTranslation();
  const { state } = useMergen();
  const now = useNow();
  if (state.orders.length === 0) return null;
  return (
    <section aria-labelledby="orders-title" className="rounded-[20px] bg-card shadow-card">
      <div className="border-b border-border px-5 pt-4 pb-3">
        <h2 id="orders-title" className="text-[15px] leading-5 font-semibold">
          {t("orders.title")}
        </h2>
        <p className="mt-0.5 text-[13px] leading-[18px] text-pretty text-muted-foreground">
          {t("orders.note")}
        </p>
      </div>
      <ul className="flex flex-col">
        <AnimatePresence initial={false}>
          {state.orders.map((order) => (
            <Row key={order.id} order={order} now={now} />
          ))}
        </AnimatePresence>
      </ul>
    </section>
  );
}
