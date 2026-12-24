import { useSyncExternalStore } from "react";
import { Toaster } from "@/components/ui/sonner";
import { useIsDesktop } from "@/lib/use-media-query";

type Place = "page" | "stuck" | "layer";

/**
 * Where a toast goes on a phone, so that it never covers a button:
 * - page: at the bottom centre, where the page ends. Activity has nothing stuck to the bottom
 *   edge, nor has Pay while its keys are out, nor My number once its guide is closed. Not at the
 *   top: there it hid the first row of Activity and the top of the number card.
 * - stuck: a button is stuck to the bottom edge (`.edge-action` and `.guide-action` in
 *   index.css). The toast comes from the top, below the header, over the picture.
 * - layer: a tray or a dialog is open. A tray's buttons are at its bottom, and it is at most 80%
 *   of the screen high: the toast comes from the top edge, over the dimmed page.
 */
const PLACES = {
  page: { position: "bottom-center", edge: { bottom: "max(1rem, env(safe-area-inset-bottom))" } },
  stuck: { position: "top-center", edge: { top: "calc(env(safe-area-inset-top) + 80px)" } },
  layer: { position: "top-center", edge: { top: "max(1rem, env(safe-area-inset-top))" } },
} as const;

function placeOnPhone(): Place {
  // A tray or a dialog that is open. One that is closing stays on the page for its exit
  // animation with data-state="closed", and the toast must not wait over the header for it.
  if (
    document.querySelector(
      '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]',
    )
  ) {
    return "layer";
  }
  if (document.querySelector(".edge-action, .guide-action")) return "stuck";
  return "page";
}

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  // Also when a tray starts to close: Radix then sets data-state="closed" before it removes it.
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["data-state"],
  });
  return () => observer.disconnect();
}

/**
 * Stacked toasts for background events only. Bottom-right on wide screens, no wider than their
 * words (index.css); on a phone as PLACES says.
 *
 * A toast only reports. It has no button, so it takes no press: a press on it
 * goes to whatever is under it. Before this, a toast that sat over the tabs ate
 * every tap on them until it left, four seconds later.
 * Colours come from the popover/border tokens in the shadcn wrapper.
 */
export function AppToaster() {
  const isDesktop = useIsDesktop();
  const place = useSyncExternalStore(subscribe, placeOnPhone, () => "page" as const);
  const { position, edge } = PLACES[place];
  return (
    <Toaster
      position={isDesktop ? "bottom-right" : position}
      visibleToasts={3}
      gap={8}
      // Sonner's own phone styles are for 600 px and below, the app's phone layout up to 640 px.
      offset={isDesktop ? 20 : edge}
      mobileOffset={{ ...edge, left: 16, right: 16 }}
      toastOptions={{ classNames: { toast: "cn-toast pointer-events-none" } }}
    />
  );
}
