/**
 * Sharing the number with whoever will pay it. The text also says what to type in a wallet
 * that has never heard of Mergen, when the wallet behind the number is of the kind that such a
 * wallet can pay. On a phone it goes to the apps there; elsewhere it is copied.
 */
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { config } from "@/lib/config";
import { formatPhone } from "@/lib/format";
import type { Claim } from "@/state/machine";
import { isSmartAddress } from "@/state/wallets/types";

export function useShare(): (claim: Claim) => void {
  const { t } = useTranslation();
  return ({ number, record }) => {
    const address = `${number}*${config.federationDomain}`;
    const shown = { number: formatPhone(number), address };
    const text = t(isSmartAddress(record.owner) ? "number.shareNumber" : "number.shareText", shown);
    const onPhone = window.matchMedia("(pointer: coarse)").matches;
    if (onPhone && typeof navigator.share === "function") {
      // Leaving the share sheet without sharing is not a failure.
      void navigator.share({ text }).catch(() => undefined);
      return;
    }
    void navigator.clipboard.writeText(text).then(
      () => toast(t("number.shared")),
      () => undefined,
    );
  };
}
