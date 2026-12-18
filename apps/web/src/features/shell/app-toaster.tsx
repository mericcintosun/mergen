import { Toaster } from "@/components/ui/sonner";
import { useIsDesktop } from "@/lib/use-media-query";

/**
 * On a phone the header bar ends at 72 px and the app's tab bar under it at
 * 132 px. Toasts start below both, with a small gap.
 */
const BELOW_TABS = 140;

/**
 * Stacked toasts for background events only. Bottom-right on wide screens. On a
 * phone they come from the top, below the header and the tabs (so they never
 * cover either), and never from the bottom, where the tray's buttons are.
 *
 * A toast only reports. It has no button, so it takes no press: a press on it
 * goes to whatever is under it. Before this, a toast that sat over the tabs ate
 * every tap on them until it left, four seconds later.
 * Colours come from the popover/border tokens in the shadcn wrapper.
 */
export function AppToaster() {
  const isDesktop = useIsDesktop();
  return (
    <Toaster
      position={isDesktop ? "bottom-right" : "top-center"}
      visibleToasts={3}
      gap={8}
      offset={isDesktop ? 20 : { top: BELOW_TABS }}
      mobileOffset={{ top: BELOW_TABS, left: 16, right: 16 }}
      toastOptions={{ classNames: { toast: "cn-toast pointer-events-none" } }}
    />
  );
}
