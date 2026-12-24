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
import { claimOf, loginBehind } from "@/state/machine";
import { useMergen } from "@/state/store";
import { quietClass } from "../shared/parts";
import { OwnWalletTray } from "../wallets/own-wallet-tray";
import { useUnlockMethod } from "../wallets/use-names";
import { usePasskeys } from "../wallets/use-passkeys";
import { Plain, WalletRow } from "../wallets/wallet-steps";

const next = <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />;

export function MoveTray({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const method = useUnlockMethod();
  const canKeep = usePasskeys();
  const [choosing, setChoosing] = useState(false);
  const claim = claimOf(state.mine);
  const from = claim?.wallet;
  const otherTest = from?.kind !== "test" ? "test" : from.second ? "first" : "second";
  // The test wallet goes with the page. A made-up number is no loss then, and one's own is.
  const own = claim !== null && loginBehind(state, claim.record) === "telegram";
  const testHint = from?.kind === "test" ? "alsoTestHint" : own ? "testHintOwn" : "testHint";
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
            {/* One that was made here before is offered, whatever the browser says of itself. */}
            {from?.kind !== "passkey" && (canKeep || state.wallets.passkey) && (
              <WalletRow
                title={t(state.wallets.passkey ? "move.to.passkeyBack" : "move.to.passkey")}
                hint={t("move.to.passkeyHint", { method })}
                end={next}
                onClick={() => moveTo("passkey")}
              />
            )}
            {/* Always there: it is the one wallet that everybody can move a number to. */}
            <WalletRow
              title={t(`move.to.${otherTest}`)}
              hint={t(`move.to.${testHint}`)}
              end={next}
              onClick={() => moveTo("test")}
            />
            {/* One side of a move has to be a wallet that this page can ask for more than a
                payment, so not from one of the person's own wallets to another. */}
            {from?.kind !== "own" && (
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
