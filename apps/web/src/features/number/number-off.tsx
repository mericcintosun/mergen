/**
 * The number after it was turned off: what that means, a check that really ran, and the way to
 * see it for oneself by trying to pay it. After that the way on is a new number, or the person's
 * own. The money is still in the wallet, and stays on the screen.
 */
import { useTranslation } from "react-i18next";
import { CircleCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NumberCard, Spinner } from "@/components/brand";
import { guideNext, type Reader } from "@/state/machine";
import { useMergen } from "@/state/store";
import { GuideCard } from "../guide/guide-card";
import { Column, TwoColumns } from "../shared/columns";
import { primaryClass, quietClass } from "../shared/parts";
import { useWalletName } from "../wallets/use-names";
import { usePasskeys } from "../wallets/use-passkeys";
import { Balance } from "./balance";
import { LinkRow } from "./link-row";

/** One quiet line from the real look-ups that ran after the number was turned off. */
function checkLine(readers: Reader[]): "checking" | "checked" | "stillFound" | "couldNotCheck" {
  if (readers.length === 0 || readers.some((r) => r.status === "checking")) return "checking";
  if (readers.some((r) => r.status === "found")) return "stillFound";
  if (readers.every((r) => r.status === "not-found")) return "checked";
  return "couldNotCheck";
}

export function NumberOff() {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const nameOf = useWalletName();
  const canKeep = usePasskeys();
  const { mine } = state;
  if (mine.kind !== "unlinked") return null;
  const { number, record, wallet } = mine.claim;
  const line = checkLine(mine.readers);
  const how = wallet.kind === "passkey" ? "passkey" : "test";
  const pay = { words: t("off.payAgain"), act: actions.payAgain };
  const again = { words: t("off.again"), act: () => actions.start(how) };
  // As on the first screen: a number of one's own goes to a wallet that stays, if there can be one.
  const stays = state.wallets.passkey || canKeep ? "passkey" : "test";
  const own = { words: t("setup.ownNumber"), act: () => actions.start(stays, "telegram") };
  const [first, ...others] = state.guide.done.blocked
    ? [again, ...(state.telegram ? [own] : []), pay]
    : [pay, again];
  const body = (
    <div className="flex flex-col gap-6">
      <NumberCard e164={number} state="revoked" layoutId="number-card">
        <LinkRow claimKey={`${record.identifier}:${record.owner}`} off wallet={nameOf(wallet)} />
      </NumberCard>
      <div className="flex flex-col items-center gap-1.5 text-center">
        <p className="text-[19px] leading-7 font-semibold" role="status">
          {t("off.doneTitle")}
        </p>
        <p className="text-[15px] leading-[22px] text-muted-foreground">{t("off.doneBody")}</p>
        <p
          aria-live="polite"
          data-testid="off-check"
          className="flex h-5 items-center gap-1.5 text-[13px] leading-[18px] text-muted-foreground"
        >
          {line === "checking" && <Spinner className="size-3.5" />}
          {line === "checked" && <CircleCheck className="size-3.5" aria-hidden />}
          {t(`off.${line}`)}
        </p>
      </div>
      <div className="flex flex-col gap-1">
        <Button className={primaryClass} onClick={first.act}>
          {first.words}
        </Button>
        {others.map(({ words, act }) => (
          <Button key={words} variant="ghost" className={quietClass} onClick={act}>
            {words}
          </Button>
        ))}
      </div>
    </div>
  );
  if (state.guide.hidden) {
    return (
      <div className="mx-auto flex max-w-[440px] flex-col gap-5">
        {body}
        <Balance />
      </div>
    );
  }
  // Whoever has seen all of it reads so first, and not under everything else on a phone.
  const seenAll = guideNext(state) === null;
  return (
    <TwoColumns>
      <div className="order-2 lg:order-none">{body}</div>
      <Column>
        <GuideCard className={seenAll ? "order-1" : "order-3"} />
        <Balance className="order-4" />
      </Column>
    </TwoColumns>
  );
}
