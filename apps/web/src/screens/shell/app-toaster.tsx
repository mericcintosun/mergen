import { Toaster } from "@/components/ui/sonner";
import { useIsDesktop } from "@/lib/use-media-query";

/** Height of the header bar (72 px) plus a small gap: phone toasts start below it. */
const BELOW_HEADER = 80;

/**
 * Stacked toasts for background events only. Bottom-right on wide screens. On a
 * phone they come from the top, below the header (so they never cover it), and
 * never from the bottom, where the tray's buttons are.
 * Colours come from the popover/border tokens in the shadcn wrapper.
 */
export function AppToaster() {
  const isDesktop = useIsDesktop();
  return (
    <Toaster
      position={isDesktop ? "bottom-right" : "top-center"}
      visibleToasts={3}
      gap={8}
      offset={isDesktop ? 20 : { top: BELOW_HEADER }}
      mobileOffset={{ top: BELOW_HEADER, left: 16, right: 16 }}
    />
  );
}
