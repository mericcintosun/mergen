/**
 * The two-button unlink confirm used from the command menu. Focus starts on
 * Cancel; nothing happens until "Unlink" is pressed.
 */
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { claimOf } from "@/state/machine";
import { useMergen } from "@/state/store";

export function RevokeConfirm({
  open,
  onOpenChange,
  onConfirmed,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  /** Called before unlinking starts, e.g. to show My number. */
  onConfirmed?: () => void;
}) {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const claim = claimOf(state.mine);
  const canRevoke = state.mine.kind === "claimed" && claim !== null;

  return (
    <Dialog open={open && canRevoke} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          cancelRef.current?.focus();
        }}
        className="gap-4 rounded-[24px] bg-popover p-6 shadow-lift sm:max-w-[380px]"
      >
        <DialogHeader>
          <DialogTitle className="text-lg leading-[26px] font-semibold">
            {t("revoke.keyboardTitle")}
          </DialogTitle>
          <DialogDescription className="text-[15px] leading-[22px] text-muted-foreground">
            {t("revoke.keyboardBody")}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="mx-0 mb-0 flex-row gap-2 rounded-none border-0 bg-transparent p-0 sm:justify-stretch">
          <DialogClose asChild>
            <Button
              ref={cancelRef}
              variant="outline"
              className="h-11 flex-1 rounded-xl text-[15px]"
            >
              {t("revoke.cancel")}
            </Button>
          </DialogClose>
          <Button
            variant="destructive"
            className="h-11 flex-1 rounded-xl text-[15px]"
            onClick={() => {
              onOpenChange(false);
              onConfirmed?.();
              actions.revoke();
            }}
          >
            {t("revoke.confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
