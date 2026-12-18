/**
 * Turning the number off: a slide, or a press for people who use a keyboard. It is the owner's
 * own act. No service can refuse or delay it.
 */
import { useTranslation } from "react-i18next";
import { MorphTray, SlideToConfirm } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { useMergen } from "@/state/store";
import { quietClass } from "../shared/parts";
import { Plain } from "../wallets/wallet-steps";

export function OffTray({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const { actions } = useMergen();
  return (
    <MorphTray
      open={open}
      onOpenChange={(now) => {
        if (!now) onClose();
      }}
      tone="neutral"
      title={t("off.title")}
      dismissible
    >
      <div className="flex flex-col gap-4">
        <Plain>{t("off.body")}</Plain>
        <div className="flex flex-col gap-2">
          <SlideToConfirm
            label={t("off.slide")}
            tone="destructive"
            keyboardConfirm={{
              title: t("off.title"),
              body: t("off.body"),
              confirm: t("off.keyboard"),
              cancel: t("off.keep"),
            }}
            onConfirm={() => {
              onClose();
              actions.unlink();
            }}
          />
          <Button variant="ghost" className={quietClass} onClick={onClose}>
            {t("off.keep")}
          </Button>
        </div>
      </div>
    </MorphTray>
  );
}
