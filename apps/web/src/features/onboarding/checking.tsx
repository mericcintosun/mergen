/**
 * What comes after the login: this device checks the answer, and the wallet may need one more
 * press. Setting up a number and making its link last longer both go through it.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { useMergen } from "@/state/store";
import { clockText, useNow } from "../shared/clock";
import { primaryClass, quietClass } from "../shared/parts";
import { useUnlockMethod } from "../wallets/use-names";

/**
 * While this device checks the login's answer. Nobody can tell how far it is, so the screen says
 * how long it takes and how long it has been, and makes up nothing in between. `since` comes from
 * the state: the person may look at another tab and come back.
 */
export function Checking({ since }: { since: number | undefined }) {
  const { t } = useTranslation();
  const { actions } = useMergen();
  const now = useNow(1000);
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-col gap-1 rounded-2xl bg-muted/60 px-4 py-3.5 text-left text-[15px] leading-[22px]">
        <div className="flex items-start justify-between gap-5">
          <p className="min-w-0 text-pretty">{t("setup.checking.body")}</p>
          <span
            role="timer"
            aria-label={t("setup.checking.elapsed")}
            className="font-mono font-medium nums"
          >
            {clockText(t, now, since ?? now)}
          </span>
        </div>
        <p className="text-pretty text-muted-foreground">{t("setup.checking.keep")}</p>
      </div>
      <Button variant="ghost" className={quietClass} onClick={actions.stopChange}>
        {t("setup.stop")}
      </Button>
    </div>
  );
}

/** The wallet has closed again while the person was logging in. Their press opens it. */
export function Confirm() {
  const { t } = useTranslation();
  const { actions } = useMergen();
  const method = useUnlockMethod();
  const [asking, setAsking] = useState(false);
  const [refused, setRefused] = useState(false);

  const confirm = async () => {
    setAsking(true);
    setRefused(false);
    const opened = await actions.confirmLink();
    setAsking(false);
    setRefused(!opened);
  };

  return (
    <div className="flex flex-col gap-1">
      {refused && (
        <p role="alert" className="pb-2 text-[15px] leading-[22px] text-pretty">
          {t("open.errors.cancelled")}
        </p>
      )}
      <Button className={primaryClass} disabled={asking} onClick={() => void confirm()}>
        {t("setup.confirm", { method })}
      </Button>
      <Button variant="ghost" className={quietClass} onClick={actions.stopChange}>
        {t("setup.stop")}
      </Button>
    </div>
  );
}
