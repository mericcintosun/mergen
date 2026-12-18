/**
 * The tray behind "I already have a Stellar wallet": the person picks one of the wallets in
 * this browser, to link a number to or to move theirs to. Once the wallet has given access the
 * work starts and the screen closes the tray; the wallet then approves the change.
 */
import { useTranslation } from "react-i18next";
import { MorphTray } from "@/components/brand";
import { useMergen } from "@/state/store";
import { useHeadingFocus, useWalletSteps } from "./wallet-steps";

export interface OwnWalletTrayProps {
  purpose: "link" | "move";
  open: boolean;
  onClose: () => void;
  /** A wallet made here instead, offered when no wallet was found. */
  onUseOurs: () => void;
}

export function OwnWalletTray({ purpose, open, onClose, onUseOurs }: OwnWalletTrayProps) {
  const { t } = useTranslation();
  const { state, actions } = useMergen();

  const { title, body } = useWalletSteps({
    purpose,
    backLabel: t("tray.close"),
    onBack: onClose,
    onUseOurs,
  });
  useHeadingFocus(open, title);

  return (
    <MorphTray
      open={open}
      onOpenChange={(next) => {
        if (next) return;
        if (state.wallets.ask.status !== "idle") actions.leaveWalletAsk();
        onClose();
      }}
      tone="neutral"
      title={title}
      dismissible
    >
      {body}
    </MorphTray>
  );
}
