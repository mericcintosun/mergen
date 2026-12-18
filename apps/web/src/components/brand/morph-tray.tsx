import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { AnimatePresence, m } from "motion/react";
import { OctagonAlert, TriangleAlert, type LucideIcon } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from "@/components/ui/drawer";
import { morph, enter, exit, textSwap } from "@/lib/motion";
import { useIsDesktop } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";

export type TrayTone = "neutral" | "caution" | "success" | "danger";

export interface MorphTrayProps {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  tone: TrayTone;
  title: string;
  description?: string;
  /** False while something is in flight: no Esc, no outside click, no drag-dismiss. */
  dismissible: boolean;
  /** Shared-element morph from the trigger (desktop Dialog only). */
  layoutId?: string;
  /** Where focus starts. Defaults to the tray heading. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  children: ReactNode;
}

const toneStyle: Record<TrayTone, { band: string; title: string; icon?: LucideIcon }> = {
  neutral: { band: "", title: "text-foreground" },
  caution: { band: "bg-caution-tint", title: "text-caution", icon: TriangleAlert },
  // No icon: the receipt body draws its own check.
  success: { band: "bg-wallet-tint", title: "text-wallet-ink" },
  // An opaque tint: on phones the band is the drawer's own background, and a see-through
  // one would let the page show behind the heading.
  danger: { band: "bg-danger-tint", title: "text-destructive", icon: OctagonAlert },
};

/** Height that follows the content with the morph spring. */
function useMeasuredHeight() {
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | "auto">("auto");
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      if (entry) setHeight(entry.borderBoxSize[0]?.blockSize ?? entry.contentRect.height);
    });
    ro.observe(el);
    return () => ro.disconnect();
  });
  return { ref, height };
}

function TrayBody({
  tone,
  title,
  description,
  titleRef,
  TitleEl,
  DescriptionEl,
  inDrawer = false,
  children,
}: {
  tone: TrayTone;
  /** In the drawer the tint fills the whole top, handle included, so the band is clear. */
  inDrawer?: boolean;
  title: string;
  description?: string;
  titleRef: RefObject<HTMLHeadingElement | null>;
  TitleEl: typeof DialogTitle | typeof DrawerTitle;
  DescriptionEl: typeof DialogDescription | typeof DrawerDescription;
  children: ReactNode;
}) {
  const { ref, height } = useMeasuredHeight();
  const style = toneStyle[tone];
  const Icon = style.icon;
  return (
    <m.div animate={{ height }} transition={morph} className="overflow-hidden">
      <div ref={ref}>
        {/* One title element (a dialog has exactly one); its text swaps in place. */}
        <div
          className={cn(
            "flex flex-col gap-1.5 px-5 pt-6 pb-4 text-left transition-colors duration-200 sm:px-6",
            !inDrawer && style.band,
            inDrawer && "pt-4",
          )}
        >
          <TitleEl asChild>
            <h2
              ref={titleRef}
              tabIndex={-1}
              className={cn(
                "flex items-center gap-2 text-[22px] leading-7 font-semibold tracking-[-0.01em] transition-colors duration-200 outline-none",
                style.title,
              )}
            >
              {Icon && <Icon aria-hidden className="size-5 shrink-0" />}
              <span className="relative inline-grid">
                <AnimatePresence mode="popLayout" initial={false}>
                  <m.span key={title} className="col-start-1 row-start-1" {...textSwap}>
                    {title}
                  </m.span>
                </AnimatePresence>
              </span>
            </h2>
          </TitleEl>
          <DescriptionEl
            className={cn(
              "text-[15px] leading-[22px] text-muted-foreground",
              !description && "sr-only",
            )}
          >
            {description ?? title}
          </DescriptionEl>
        </div>
        {/* The body crossfades between states (keyed by title) while the height springs. */}
        <AnimatePresence mode="popLayout" initial={false}>
          <m.div
            key={title}
            className={cn(
              "px-5 pt-4 pb-6 sm:px-6",
              inDrawer && "bg-popover pb-[calc(1.5rem+env(safe-area-inset-bottom))]",
            )}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0, transition: enter }}
            exit={{ opacity: 0, y: -4, transition: exit }}
          >
            {children}
          </m.div>
        </AnimatePresence>
      </div>
    </m.div>
  );
}

/**
 * Counts the openings, so that each one is a tray of its own. Somebody who closes a tray and
 * opens it again while the old one is still sliding away would otherwise get that one back, and
 * it would close itself a moment later.
 */
function useOpening(open: boolean): number {
  const [state, setState] = useState({ open, count: 0 });
  if (state.open !== open) setState({ open, count: open ? state.count + 1 : state.count });
  return state.count;
}

/**
 * One surface that changes shape: a Dialog at 640 px and wider, a Drawer
 * (vaul) below. Content height springs and states crossfade. Focus starts on
 * the heading, or on initialFocusRef (e.g. Cancel on the "new number" tray).
 */
export function MorphTray({
  open,
  onOpenChange,
  tone,
  title,
  description,
  dismissible,
  layoutId,
  initialFocusRef,
  children,
}: MorphTrayProps) {
  const isDesktop = useIsDesktop();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const opening = useOpening(open);

  const onOpenAutoFocus = (e: Event) => {
    e.preventDefault();
    (initialFocusRef?.current ?? titleRef.current)?.focus();
  };

  if (isDesktop) {
    return (
      <Dialog
        key={opening}
        open={open}
        onOpenChange={(o) => (dismissible || o ? onOpenChange(o) : undefined)}
      >
        <DialogContent
          showCloseButton={false}
          onOpenAutoFocus={onOpenAutoFocus}
          onEscapeKeyDown={(e) => {
            if (!dismissible) e.preventDefault();
          }}
          onInteractOutside={(e) => {
            if (!dismissible) e.preventDefault();
          }}
          className={cn(
            // On its way out it takes no press that was meant for the page.
            "gap-0 overflow-visible bg-transparent p-0 ring-0 data-closed:pointer-events-none sm:max-w-[420px]",
            layoutId && "data-open:animate-none data-closed:animate-none",
          )}
        >
          <m.div
            layoutId={layoutId}
            transition={morph}
            // Radius in style so the shared-element morph corrects it while scaling.
            style={{ borderRadius: 24 }}
            data-tone={tone}
            className="overflow-hidden rounded-[24px] bg-popover text-popover-foreground shadow-lift ring-1 ring-foreground/5"
          >
            <TrayBody
              tone={tone}
              title={title}
              description={description}
              titleRef={titleRef}
              TitleEl={DialogTitle}
              DescriptionEl={DialogDescription}
            >
              {children}
            </TrayBody>
          </m.div>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Drawer
      key={opening}
      open={open}
      onOpenChange={onOpenChange}
      dismissible={dismissible}
      repositionInputs={false}
    >
      <DrawerContent
        onOpenAutoFocus={onOpenAutoFocus}
        data-tone={tone}
        className={cn(
          "max-h-[92dvh] rounded-t-[28px]! border-t-0! bg-popover shadow-sheet transition-colors duration-200",
          toneStyle[tone].band,
        )}
      >
        <div className="overflow-y-auto">
          <TrayBody
            tone={tone}
            title={title}
            description={description}
            titleRef={titleRef}
            TitleEl={DrawerTitle}
            DescriptionEl={DrawerDescription}
            inDrawer
          >
            {children}
          </TrayBody>
        </div>
      </DrawerContent>
    </Drawer>
  );
}
