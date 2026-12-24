/**
 * Sharing the number with whoever will pay it. The text has the way to Pay, without the number
 * in the link. It also says what to type in a wallet that has never heard of Mergen, when the
 * wallet behind the number is of the kind that such a wallet can pay. On a phone it goes to the
 * apps there; elsewhere, and where a phone does not let the page do that, it is copied.
 *
 * Not for a person's own number: such a wallet asks our server who it is, with the number in
 * the address of the question. That way still works, but nobody is sent there from here. Nor for
 * a practice number: such a wallet could not say that it is one.
 */
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { config } from "@/lib/config";
import { formatPhone } from "@/lib/format";
import { loginBehind, type Claim } from "@/state/machine";
import { useMergen } from "@/state/store";
import { isSmartAddress } from "@/state/wallets/types";

export function useShare(): (claim: Claim) => void {
  const { t } = useTranslation();
  const { state } = useMergen();
  return ({ number, record }) => {
    const shown = {
      number: formatPhone(number),
      page: new URL("/app/pay", window.location.origin).href,
    };
    const text =
      isSmartAddress(record.owner) || loginBehind(state, record)
        ? t("number.shareNumber", shown)
        : t("number.shareText", { ...shown, address: `${number}*${config.federationDomain}` });
    const copy = () =>
      navigator.clipboard.writeText(text).then(
        () => void toast(t("number.shared")),
        () => undefined,
      );
    const onPhone = window.matchMedia("(pointer: coarse)").matches;
    if (onPhone && typeof navigator.share === "function") {
      // Leaving the share sheet without sharing is not a failure. Some browsers inside other
      // apps have the function and refuse it: then the press would do nothing at all.
      void navigator
        .share({ text })
        .catch((error: unknown) =>
          error instanceof DOMException && error.name === "AbortError" ? undefined : copy(),
        );
      return;
    }
    void copy();
  };
}
