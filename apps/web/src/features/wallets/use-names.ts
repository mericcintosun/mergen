/** What to call things the device and the person already have a name for. */
import { useTranslation } from "react-i18next";
import { unlockMethod } from "@mergenpay/passkey/support";
import type { Wallet } from "@/state/wallets/types";

/** How this device asks for its owner: "Face ID", "Windows Hello" and so on. */
export function useUnlockMethod(): string {
  const { t } = useTranslation();
  return t(`method.${unlockMethod()}`);
}

/** The name of a wallet: "Your wallet", "Your test wallet", or the one its maker gave it. */
export function useWalletName(): (wallet: Wallet) => string {
  const { t } = useTranslation();
  return (wallet) => {
    if (wallet.kind === "own") return wallet.name;
    return t(wallet.kind === "test" && wallet.second ? "wallet.second" : `wallet.${wallet.kind}`);
  };
}
