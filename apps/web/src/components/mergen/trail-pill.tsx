import { useEffect, useId, useRef, type KeyboardEvent } from "react";
import { AnimatePresence, m, useReducedMotion } from "motion/react";
import { Check, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { enter, exit, morph } from "@/lib/motion";
import { cn } from "@/lib/utils";

export interface TrailPillProps {
  steps: { label: string; done: boolean }[];
  current: number | "done";
  hint: string;
  doneText: string;
  expanded: boolean;
  onExpandedChange: (e: boolean) => void;
  onDismiss: () => void;
  /** Shown once every step is done: start the loop again. */
  onRestart?: () => void;
  labels: { title: string; hide: string; restart?: string };
  className?: string;
}

/**
 * A small island that tracks the guided loop. Collapsed it shows progress
 * dots and labels.title (e.g. "Try the whole loop · 2 of 4"); tapped, it morphs (layout, morph spring) into a card with
 * the steps and the current hint. Esc collapses it.
 */
export function TrailPill({
  steps,
  current,
  hint,
  doneText,
  expanded,
  onExpandedChange,
  onDismiss,
  onRestart,
  labels,
  className,
}: TrailPillProps) {
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const total = steps.length;
  const position = current === "done" ? total : Math.min(current + 1, total);
  const finished = current === "done";

  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector('[role="dialog"]')) onExpandedChange(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded, onExpandedChange]);

  /**
   * Under a tall screen on a phone the pill sits at the end of the page, so the
   * card it opens into can reach past the bottom edge. When the person opens
   * it, bring the whole card into view once it has grown.
   */
  function toggle() {
    const opening = !expanded;
    onExpandedChange(opening);
    if (!opening) return;
    window.setTimeout(
      () => {
        rootRef.current?.scrollIntoView({
          block: "nearest",
          behavior: reduce ? "auto" : "smooth",
        });
      },
      reduce ? 0 : 420,
    );
  }

  function onToggleKey(e: KeyboardEvent) {
    if (e.key === "Escape" && expanded) {
      e.stopPropagation();
      onExpandedChange(false);
    }
  }

  return (
    <m.div
      ref={rootRef}
      layout
      transition={morph}
      data-slot="trail-pill"
      data-expanded={expanded}
      style={{ borderRadius: expanded ? 22 : 999 }}
      className={cn(
        "pointer-events-auto scroll-mb-4 overflow-hidden bg-primary text-primary-foreground shadow-lift",
        expanded ? "w-[min(340px,calc(100vw-2rem))]" : "w-auto",
        className,
      )}
    >
      <m.button
        layout="position"
        type="button"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={toggle}
        onKeyDown={onToggleKey}
        className="flex h-11 w-full items-center gap-3 pr-4 pl-3.5 text-left text-sm font-medium outline-none focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-primary-foreground"
      >
        <span aria-hidden className="flex items-center gap-1">
          {steps.map((s, i) => (
            <span
              key={i}
              className={cn(
                "size-1.5 rounded-full transition-colors duration-200",
                s.done ? "bg-primary-foreground" : "bg-primary-foreground/30",
                !s.done && i === position - 1 && !finished && "bg-primary-foreground/70",
              )}
            />
          ))}
        </span>
        <span className="flex-1 whitespace-nowrap nums">{labels.title}</span>
      </m.button>

      <AnimatePresence initial={false}>
        {expanded && (
          <m.div
            key="panel"
            id={panelId}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { ...enter, delay: 0.08 } }}
            exit={{ opacity: 0, transition: exit }}
            className="px-4 pt-1 pb-4"
          >
            <ol className="flex flex-col gap-2">
              {steps.map((s, i) => {
                const isCurrent = !finished && i === position - 1;
                return (
                  <li
                    key={i}
                    aria-current={isCurrent ? "step" : undefined}
                    className={cn(
                      "flex items-center gap-2.5 text-sm leading-5",
                      !s.done && !isCurrent && "text-primary-foreground/55",
                    )}
                  >
                    <span
                      className={cn(
                        "grid size-5 shrink-0 place-items-center rounded-full border",
                        s.done
                          ? "border-transparent bg-primary-foreground text-primary"
                          : "border-primary-foreground/30",
                      )}
                    >
                      {s.done && <Check className="size-3" strokeWidth={3} aria-hidden />}
                    </span>
                    {s.label}
                  </li>
                );
              })}
            </ol>
            <p
              className="mt-3 text-[13px] leading-[18px] text-primary-foreground/75"
              aria-live="polite"
            >
              {finished ? doneText : hint}
            </p>
            <div className="mt-3 flex justify-end gap-1">
              {finished && onRestart && labels.restart && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={onRestart}
                  className="h-9 gap-1.5 rounded-lg px-3 text-[13px] text-primary-foreground/80 hover:bg-primary-foreground/10 hover:text-primary-foreground"
                >
                  <RotateCcw className="size-3.5" aria-hidden />
                  {labels.restart}
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                onClick={onDismiss}
                className="h-9 gap-1.5 rounded-lg px-3 text-[13px] text-primary-foreground/80 hover:bg-primary-foreground/10 hover:text-primary-foreground"
              >
                <X className="size-3.5" aria-hidden />
                {labels.hide}
              </Button>
            </div>
          </m.div>
        )}
      </AnimatePresence>
    </m.div>
  );
}
