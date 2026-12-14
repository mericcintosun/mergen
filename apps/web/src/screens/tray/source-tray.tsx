/**
 * "From:" on Pay, and the tray it opens: which wallet the money comes from.
 *
 * Two choices: our test wallet (made in this tab, with free test money) or the
 * person's own Stellar wallet in this browser. The list of wallets and the steps
 * around it are in wallet-steps.tsx.
 */
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MorphTray } from "@/components/mergen";
import type { Source } from "@/state/machine";
import { useMergen } from "@/state/store";
import { quietClass } from "../parts";
import { Plain, WalletRow, currentMark, useHeadingFocus, useWalletSteps } from "./wallet-steps";

type Step = "source" | "wallets";

export function SourceControl() {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const { wallets } = state;
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>("source");

  // Once a wallet has given access the choice is made: the tray closes by itself.
  const [seenConnected, setSeenConnected] = useState(wallets.connected);
  if (seenConnected !== wallets.connected) {
    setSeenConnected(wallets.connected);
    if (wallets.connected && open && step === "wallets") setOpen(false);
  }

  const paysFromOwn = wallets.source === "own" && wallets.connected !== null;
  const name = paysFromOwn && wallets.connected ? wallets.connected.name : t("source.test");

  const close = () => {
    setOpen(false);
    if (wallets.ask.status !== "idle") actions.leaveWalletAsk();
  };
  const choose = (source: Source) => {
    actions.chooseSource(source);
    close();
  };
  const openList = () => {
    setStep("wallets");
    actions.findWallets();
  };

  const list = useWalletSteps({
    purpose: "pay",
    backLabel: t("source.back"),
    onBack: () => setStep("source"),
    onUseOurs: () => choose("test"),
  });

  let title: string;
  let body: ReactNode;
  if (step === "source") {
    title = t("source.title");
    body = (
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <WalletRow
            title={t("source.test")}
            hint={t("source.testHint")}
            current={!paysFromOwn}
            end={!paysFromOwn ? currentMark : null}
            onClick={() => choose("test")}
          />
          {wallets.connected ? (
            <WalletRow
              title={wallets.connected.name}
              hint={t("source.own")}
              current={paysFromOwn}
              end={paysFromOwn ? currentMark : null}
              onClick={() => choose("own")}
            />
          ) : (
            <WalletRow
              title={t("source.own")}
              hint={t("source.ownHint")}
              end={<ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
              onClick={openList}
            />
          )}
        </div>
        <Plain muted>{t("source.footnote")}</Plain>
        <div className="flex flex-col gap-1">
          {wallets.connected && (
            <Button variant="ghost" className={quietClass} onClick={openList}>
              {t("source.another")}
            </Button>
          )}
          <Button variant="ghost" className={quietClass} onClick={close}>
            {t("tray.close")}
          </Button>
        </div>
      </div>
    );
  } else {
    ({ title, body } = list);
  }

  const resetFocus = useHeadingFocus(open, title);

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        aria-haspopup="dialog"
        onClick={() => {
          setStep("source");
          resetFocus();
          setOpen(true);
        }}
        className="-ml-2 h-11 max-w-full min-w-0 shrink gap-1 rounded-xl px-2 text-[14px] font-normal text-muted-foreground"
      >
        <span className="shrink-0">{t("source.from")}</span>
        <span className="truncate font-medium text-foreground">{name}</span>
        <ChevronDown className="size-4 shrink-0" aria-hidden />
      </Button>
      <MorphTray
        open={open}
        onOpenChange={(next) => {
          if (!next) close();
        }}
        tone="neutral"
        title={title}
        dismissible
      >
        {body}
      </MorphTray>
    </>
  );
}
