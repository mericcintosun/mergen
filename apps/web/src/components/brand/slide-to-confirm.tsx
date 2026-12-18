import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { animate, m, useMotionValue, useTransform } from "motion/react";
import { ChevronsRight } from "lucide-react";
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
import { snap } from "@/lib/motion";
import { cn } from "@/lib/utils";

export interface SlideToConfirmProps {
  label: string;
  onConfirm: () => void;
  tone?: "destructive";
  /** Share of the track the handle must cross (0.85). */
  threshold?: number;
  /** Keyboard and screen-reader path: Enter, Space or a tap opens a two-button confirm. */
  keyboardConfirm: { title: string; body?: string; confirm: string; cancel: string };
  disabled?: boolean;
  className?: string;
}

const HANDLE = 48;
const PAD = 4;

/**
 * Slide to confirm (used for revoke). Drag the handle past the threshold; the
 * track fills with the destructive colour as you go. Short of the threshold it
 * springs back. Enter/Space (or a plain tap) opens a two-button confirm
 * instead, so the action never depends on a gesture.
 */
export function SlideToConfirm({
  label,
  onConfirm,
  tone,
  threshold = 0.85,
  keyboardConfirm,
  disabled = false,
  className,
}: SlideToConfirmProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [max, setMax] = useState(0);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [done, setDone] = useState(false);
  const dragged = useRef(false);
  const x = useMotionValue(0);

  useLayoutEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const measure = () => setMax(Math.max(0, el.clientWidth - HANDLE - PAD * 2));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (disabled) {
      setDone(false);
      x.set(0);
    }
  }, [disabled, x]);

  const progress = useTransform(x, (v) => (max > 0 ? Math.min(1, Math.max(0, v / max)) : 0));
  const fillWidth = useTransform(x, (v) => v + HANDLE + PAD);
  const labelOpacity = useTransform(progress, [0, 0.6], [1, 0]);
  const fillOpacity = useTransform(progress, [0, 1], [0.35, 1]);

  function finish() {
    setDone(true);
    navigator.vibrate?.(10);
    onConfirm();
  }

  function onDragEnd() {
    if (x.get() >= threshold * max) {
      animate(x, max, snap);
      finish();
    } else {
      animate(x, 0, snap);
    }
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setConfirmOpen(true);
    }
  }

  const destructive = tone === "destructive";

  return (
    <>
      <div
        ref={trackRef}
        data-slot="slide-to-confirm"
        data-disabled={disabled || undefined}
        className={cn(
          "relative h-14 w-full touch-pan-y overflow-hidden rounded-full bg-muted p-1 shadow-[inset_0_1px_2px_rgb(23_24_26/0.06)] select-none data-disabled:opacity-50",
          className,
        )}
      >
        <m.div
          aria-hidden
          className={cn(
            "absolute inset-y-0 left-0 rounded-full",
            destructive ? "bg-destructive/15 dark:bg-destructive/20" : "bg-accent",
          )}
          style={{ width: fillWidth, opacity: fillOpacity }}
        />
        <m.span
          aria-hidden
          className="pointer-events-none absolute inset-0 flex items-center justify-center pl-12 text-[15px] font-medium text-muted-foreground"
          style={{ opacity: labelOpacity }}
        >
          {label}
        </m.span>
        <m.button
          type="button"
          aria-label={label}
          aria-haspopup="dialog"
          disabled={disabled || done}
          drag={disabled || done ? false : "x"}
          dragConstraints={{ left: 0, right: max }}
          dragElastic={0}
          dragMomentum={false}
          onPointerDown={(e) => {
            dragged.current = false;
            // Motion turns Enter into a pointer press of its own making. The drawer around this
            // would try to follow that pointer, which does not exist.
            if (!e.nativeEvent.isTrusted) e.stopPropagation();
          }}
          onDragStart={() => {
            dragged.current = true;
          }}
          onDragEnd={onDragEnd}
          onKeyDown={onKeyDown}
          onClick={() => {
            if (!dragged.current) setConfirmOpen(true);
          }}
          whileTap={{ scale: 0.97 }}
          style={{ x }}
          className={cn(
            "relative z-10 grid size-12 cursor-grab place-items-center rounded-full bg-card shadow-lift active:cursor-grabbing",
            destructive ? "text-destructive" : "text-foreground",
          )}
        >
          <ChevronsRight className="size-5" aria-hidden />
        </m.button>
      </div>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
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
              {keyboardConfirm.title}
            </DialogTitle>
            <DialogDescription
              className={
                keyboardConfirm.body
                  ? "text-[15px] leading-[22px] text-muted-foreground"
                  : "sr-only"
              }
            >
              {keyboardConfirm.body ?? keyboardConfirm.title}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="mx-0 mb-0 flex-row gap-2 rounded-none border-0 bg-transparent p-0 sm:justify-stretch">
            <DialogClose asChild>
              <Button
                ref={cancelRef}
                variant="outline"
                className="h-11 flex-1 rounded-xl text-[15px]"
              >
                {keyboardConfirm.cancel}
              </Button>
            </DialogClose>
            <Button
              variant={destructive ? "destructive" : "secondary"}
              className="h-11 flex-1 rounded-xl text-[15px]"
              onClick={() => {
                setConfirmOpen(false);
                animate(x, max, snap);
                finish();
              }}
            >
              {keyboardConfirm.confirm}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
