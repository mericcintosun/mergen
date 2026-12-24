/**
 * The last look before money moves: how much, to which number, and who has that number now.
 *
 * The three pictures are the point of this step. The payer can compare them with the person,
 * and the line above them says what has changed since the last time: nothing, a new wallet, or
 * a new owner. A number with a new owner cannot be paid until the payer says the pictures are
 * right.
 */
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { HoldToConfirm, Pictures } from "@/components/brand";
import { isMine, loginBehind, type Tray } from "@/state/machine";
import { formatMoney } from "@/state/money";
import { useMergen } from "@/state/store";
import { agoText, useNow } from "../../shared/clock";
import { LoginLine, primaryClass, quietClass } from "../../shared/parts";
import { useUnlockMethod } from "../../wallets/use-names";
import { Buttons, Caution, TrayNote, typed } from "./parts";

type ConfirmTray = Extract<Tray, { kind: "confirm" }>;

function Person({ tray }: { tray: ConfirmTray }) {
  const { t } = useTranslation();
  const { state } = useMergen();
  const now = useNow(1000);
  const { record } = tray.recipient;
  const ago = agoText(t, record.ownerSince, now);
  const login = loginBehind(state, record);
  const mine = isMine(state, record);
  const hint = mine
    ? t("tray.confirm.mine")
    : tray.familiar === "moved"
      ? t("tray.confirm.moved", { ago })
      : tray.familiar === "first" && !tray.isNew
        ? t("tray.confirm.first")
        : tray.familiar === "same"
          ? t("pay.familiar.same")
          : t("pictures.theirsHint");
  return (
    <div className="flex items-center justify-between gap-4 rounded-2xl bg-muted/60 px-4 py-3.5">
      <p className="min-w-0">
        <span className="block text-[15px] leading-5 font-medium">
          {t(mine ? "pictures.mine" : "pictures.theirs")}
        </span>
        <span className="mt-0.5 block text-[13px] leading-[18px] text-pretty text-muted-foreground">
          {hint}
        </span>
        {login && <LoginLine login={login} className="mt-1" />}
      </p>
      <Pictures mark={record.mark} className="[&>span]:bg-card" />
    </div>
  );
}

export function ConfirmBody({ tray }: { tray: ConfirmTray }) {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const now = useNow(1000);
  const method = useUnlockMethod();
  const money = typed(tray.money);
  const cancel = (
    <Button variant="ghost" className={quietClass} onClick={actions.closeTray}>
      {t("tray.confirm.cancel")}
    </Button>
  );

  if (!tray.sure) {
    return (
      <div className="flex flex-col gap-4">
        <Caution>{t("tray.confirm.changed")}</Caution>
        <Person tray={tray} />
        <Buttons>
          <Button className={primaryClass} onClick={actions.closeTray}>
            {t("tray.confirm.dont")}
          </Button>
          <Button variant="ghost" className={quietClass} onClick={actions.confirmPerson}>
            {t("tray.confirm.sure")}
          </Button>
        </Buttons>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {tray.isNew && tray.familiar === "first" && !isMine(state, tray.recipient.record) && (
        <Caution>
          {t("tray.confirm.isNew", { ago: agoText(t, tray.recipient.record.ownerSince, now) })}
        </Caution>
      )}
      <Person tray={tray} />
      {tray.money.currency === "XLM" && (
        <p className="text-[14px] leading-5 text-pretty text-muted-foreground">
          {t("tray.confirm.rate", { money: formatMoney(tray.money.amount, "XLM") })}
        </p>
      )}
      {tray.note && <TrayNote note={tray.note} />}
      <Buttons>
        {tray.from.kind === "passkey" ? (
          // The fingerprint is the confirmation: a hold before it would ask twice.
          <Button className={primaryClass} onClick={actions.confirmSend}>
            {t("tray.confirm.passkey", { method })}
          </Button>
        ) : (
          <HoldToConfirm
            label={t("tray.confirm.hold")}
            holdingLabel={t("tray.confirm.holding")}
            description={t("tray.confirm.holdDescription", { money })}
            onConfirm={actions.confirmSend}
          />
        )}
        {cancel}
      </Buttons>
    </div>
  );
}
