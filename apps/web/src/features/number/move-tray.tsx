/**
 * Changing the wallet behind the number. The number and the pictures stay; both wallets approve
 * the move, and nobody else has a say in it. The tray closes as soon as it starts: the card
 * behind it shows how it goes.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight } from "lucide-react";
import { MorphTray } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { claimOf } from "@/state/machine";
import { useMergen } from "@/state/store";
import { quietClass } from "../shared/parts";
import { OwnWalletTray } from "../wallets/own-wallet-tray";
import { useUnlockMethod } from "../wallets/use-names";
import { Plain, WalletRow } from "../wallets/wallet-steps";

const next = <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />;

export function MoveTray({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const method = useUnlockMethod();
  const [choosing, setChoosing] = useState(false);
  const from = claimOf(state.mine)?.wallet.kind;
  // The person's wallet agreed and the move has started.
  if (choosing && state.mine.kind === "moving") setChoosing(false);

  const moveTo = (how: "passkey" | "test") => {
    onClose();
    actions.moveTo(how);
  };

  return (
    <>
      <MorphTray
        open={open}
        onOpenChange={(now) => {
          if (!now) onClose();
        }}
        tone="neutral"
        title={t("move.title")}
        dismissible
      >
        <div className="flex flex-col gap-4">
          <Plain>{t("move.lead")}</Plain>
          <div className="flex flex-col gap-2">
            {from !== "passkey" && (
              <WalletRow
                title={t(state.wallets.passkey ? "move.to.passkeyBack" : "move.to.passkey")}
                hint={t("move.to.passkeyHint", { method })}
                end={next}
                onClick={() => moveTo("passkey")}
              />
            )}
            {from !== "test" && (
              <WalletRow
                title={t("move.to.test")}
                hint={t("move.to.testHint")}
                end={next}
                onClick={() => moveTo("test")}
              />
            )}
            {/* One side of a move has to be a wallet that this page can ask for more than a
                payment, so not from one of the person's own wallets to another. */}
            {from !== "own" && (
              <WalletRow
                title={t("move.to.own")}
                hint={t("move.to.ownHint")}
                end={next}
                onClick={() => {
                  onClose();
                  setChoosing(true);
                  actions.findWallets();
                }}
              />
            )}
          </div>
          <Button variant="ghost" className={quietClass} onClick={onClose}>
            {t("tray.close")}
          </Button>
        </div>
      </MorphTray>
      <OwnWalletTray
        purpose="move"
        open={choosing}
        onClose={() => setChoosing(false)}
        onUseOurs={() => setChoosing(false)}
      />
    </>
  );
}
