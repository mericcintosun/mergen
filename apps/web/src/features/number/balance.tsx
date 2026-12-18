/**
 * What is in the wallet the number leads to: in dollars, and in the money of the person's
 * country. The card is there from the start, so that nothing jumps when the amount is known.
 */
import { useTranslation } from "react-i18next";
import { AnimatedNumber } from "@/components/brand";
import { cn } from "@/lib/utils";
import { balanceInDollars } from "@/state/machine";
import { MONEY_FORMAT, formatLocal } from "@/state/money";
import { useMergen } from "@/state/store";
import { useLocalCurrency } from "../shared/local-currency";
import { Label } from "../shared/parts";

export function Balance({ className }: { className?: string }) {
  const { t } = useTranslation();
  const { state } = useMergen();
  const currency = useLocalCurrency();
  const dollars = balanceInDollars(state);
  const local =
    dollars !== null && currency && formatLocal(dollars, currency, state.rates?.dollarsPer);
  return (
    <section
      aria-labelledby="balance-title"
      className={cn(
        "flex items-center justify-between gap-4 rounded-[20px] bg-card px-5 py-4 shadow-card",
        className,
      )}
    >
      <h2 id="balance-title" className="flex flex-col">
        <Label>{t("number.inWallet")}</Label>
        <span className="text-[13px] leading-[18px] text-muted-foreground">
          {t("number.testMoney")}
        </span>
      </h2>
      <p className="flex flex-col items-end">
        {dollars === null ? (
          <span aria-hidden className="h-7 w-24 rounded-lg bg-muted" />
        ) : (
          <AnimatedNumber
            value={dollars}
            format={{ ...MONEY_FORMAT.USDC, maximumFractionDigits: 2 }}
            className="font-mono text-[22px] leading-7 font-medium tracking-[-0.01em]"
          />
        )}
        {local && (
          <span className="font-mono text-[13px] leading-[18px] text-muted-foreground nums">
            {t("pay.amount.about", { money: local })}
          </span>
        )}
      </p>
    </section>
  );
}
