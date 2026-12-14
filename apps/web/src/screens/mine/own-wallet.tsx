/**
 * The tray behind "Use my own wallet" on My number: the person links a number to a Stellar
 * wallet they already have, instead of a demo wallet made here. Once the wallet has given
 * access linking starts and the screen closes the tray; the wallet then approves the link.
 */
import { useTranslation } from "react-i18next";
import { MorphTray } from "@/components/mergen";
import { useMergen } from "@/state/store";
import { useHeadingFocus, useWalletSteps } from "../tray/wallet-steps";

export interface OwnWalletTrayProps {
  open: boolean;
  onClose: () => void;
}

export function OwnWalletTray({ open, onClose }: OwnWalletTrayProps) {
  const { t } = useTranslation();
  const { state, actions } = useMergen();

  const close = () => {
    if (state.wallets.ask.status !== "idle") actions.leaveWalletAsk();
    onClose();
  };
  const { title, body } = useWalletSteps({
    purpose: "link",
    backLabel: t("tray.close"),
    onBack: onClose,
    onUseOurs: () => {
      onClose();
      actions.takeNumber();
    },
  });
  useHeadingFocus(open, title);

  return (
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
  );
}
