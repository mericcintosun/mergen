/**
 * What is in the person's wallet: in dollars, and in the money of their country. It is the wallet
 * that the number leads to, or the one that they opened while there is no number. The card is
 * there from the start, so that nothing jumps when the amount is known.
 *
 * It names the wallet. After a change of wallets the amount is another one, and somebody who
 * sees it drop has to see why.
 */
import { useTranslation } from "react-i18next";
import { AnimatedNumber } from "@/components/brand";
import { cn } from "@/lib/utils";
import { balanceInDollars, claimOf, hasMoved } from "@/state/machine";
import { MONEY_FORMAT, formatLocal } from "@/state/money";
import { useMergen } from "@/state/store";
import { useLocalCurrency } from "../shared/local-currency";
import { Label } from "../shared/parts";
import { useWalletName } from "../wallets/use-names";

export function Balance({ className }: { className?: string }) {
  const { t } = useTranslation();
  const { state } = useMergen();
  const nameOf = useWalletName();
  const currency = useLocalCurrency();
  const dollars = balanceInDollars(state);
  const local =
    dollars !== null && currency && formatLocal(dollars, currency, state.rates?.dollarsPer);
  const { passkey } = state.wallets;
  const wallet =
    claimOf(state.mine)?.wallet ?? (passkey && ({ kind: "passkey", ...passkey } as const));
  if (!wallet) return null;
  const which = wallet.kind === "test" && wallet.second ? "second" : wallet.kind;
  // A wallet that was made here starts with free money, also after a change of wallets: without
  // a word about it somebody would take it for what they had before.
  const about =
    wallet.kind === "own"
      ? hasMoved(state)
        ? "stayed"
        : "testMoney"
      : hasMoved(state)
        ? "stayedFree"
        : "freeMoney";
  return (
    <section
      aria-labelledby="balance-title"
      className={cn(
        "flex items-center justify-between gap-4 rounded-[20px] bg-card px-5 py-4 shadow-card",
        className,
      )}
    >
      <h2 id="balance-title" className="flex min-w-0 flex-col">
        <Label>{t(`number.inWallet.${which}`, { wallet: nameOf(wallet) })}</Label>
        <span className="text-[13px] leading-[18px] text-pretty text-muted-foreground">
          {t(`number.${about}`)}
        </span>
      </h2>
      <p className="flex shrink-0 flex-col items-end">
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
