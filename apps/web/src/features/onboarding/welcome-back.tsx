/**
 * Somebody who made a wallet here comes back: one press and their fingerprint open it. On a
 * device that does not know of it, the browser shows the passkeys it has and they pick one.
 */
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { NumberCard, Spinner, WalletChip } from "@/components/brand";
import { useMergen } from "@/state/store";
import { PhoneDot, primaryClass, quietClass } from "../shared/parts";
import { useUnlockMethod } from "../wallets/use-names";

export function WelcomeBack() {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const method = useUnlockMethod();
  const { mine } = state;
  if (mine.kind !== "locked") return null;
  return (
    <div className="mx-auto flex w-full max-w-[440px] flex-col gap-7">
      <div className="flex flex-col gap-2">
        <h1 className="text-[30px] leading-9 font-semibold tracking-[-0.018em]">
          {t("open.title")}
        </h1>
        <p className="text-[17px] leading-6 text-pretty text-muted-foreground">
          {mine.known ? t("open.body", { method }) : t("open.pick")}
        </p>
      </div>
      {/* The number is sealed until the wallet is open, so the card shows none, and nothing that
          it could begin with. */}
      <NumberCard state="placeholder" own layoutId="number-card">
        <div className="flex items-center justify-between gap-4 pt-5">
          <PhoneDot muted />
          <WalletChip label={t("wallet.passkey")} muted />
        </div>
      </NumberCard>
      <div className="flex flex-col gap-3">
        {mine.error && (
          <p role="alert" className="text-[15px] leading-[22px] text-pretty">
            {t(`open.errors.${!mine.known && mine.error === "not_found" ? "none" : mine.error}`)}
          </p>
        )}
        <div className="flex flex-col gap-1">
          <Button className={primaryClass} disabled={mine.opening} onClick={actions.openWallet}>
            {mine.opening && <Spinner className="size-4" />}
            {t(mine.opening ? "open.opening" : "open.action")}
          </Button>
          <Button
            variant="ghost"
            className={quietClass}
            disabled={mine.opening}
            onClick={actions.startWithoutSaved}
          >
            {t(mine.known ? "open.without" : "setup.back")}
          </Button>
        </div>
        {mine.known && (
          <p className="text-center text-[13px] leading-[18px] text-muted-foreground">
            {t("open.withoutHint")}
          </p>
        )}
      </div>
    </div>
  );
}
