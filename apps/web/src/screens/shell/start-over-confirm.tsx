/**
 * Asked before "Start over" while a number is still linked. Starting over forgets the link in
 * this page, so nobody could unlink it here afterwards: unlinking first is the way offered.
 */
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useMergen } from "@/state/store";
import { primaryClass, quietClass } from "../parts";

export function StartOverConfirm({
  open,
  onOpenChange,
  onUnlink,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called before unlinking starts, e.g. to show My number. */
  onUnlink: () => void;
}) {
  const { t } = useTranslation();
  const { state, actions } = useMergen();

  return (
    <Dialog open={open && state.mine.kind === "claimed"} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="gap-5 rounded-[24px] bg-popover p-6 shadow-lift sm:max-w-[380px]"
      >
        <DialogHeader>
          <DialogTitle className="text-lg leading-[26px] font-semibold">
            {t("shell.stillLinked.title")}
          </DialogTitle>
          <DialogDescription className="text-[15px] leading-[22px] text-pretty text-muted-foreground">
            {t("shell.stillLinked.body")}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="mx-0 mb-0 flex-col gap-1 rounded-none border-0 bg-transparent p-0 sm:flex-col">
          <Button
            className={primaryClass}
            onClick={() => {
              onOpenChange(false);
              onUnlink();
              actions.revoke();
            }}
          >
            {t("shell.stillLinked.unlink")}
          </Button>
          <Button
            variant="ghost"
            className={quietClass}
            onClick={() => {
              onOpenChange(false);
              actions.startOver();
            }}
          >
            {t("shell.stillLinked.anyway")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
