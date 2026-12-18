import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { m } from "motion/react";
import { Delete } from "lucide-react";
import { press } from "@/lib/motion";
import { cn } from "@/lib/utils";

export interface KeypadProps {
  onDigit: (d: string) => void;
  onBackspace: () => void;
  onClear: () => void;
  onPaste?: (text: string) => void;
  /**
   * The plus that starts an international number: the "+" of a physical
   * keyboard, or a long press on 0 as on a phone. Without it neither does
   * anything.
   */
  onPlus?: () => void;
  disabled?: boolean;
  labels: { backspace: string; clear: string; group: string };
  className?: string;
}

const DIGITS: { digit: string; letters: string }[] = [
  { digit: "1", letters: "" },
  { digit: "2", letters: "ABC" },
  { digit: "3", letters: "DEF" },
  { digit: "4", letters: "GHI" },
  { digit: "5", letters: "JKL" },
  { digit: "6", letters: "MNO" },
  { digit: "7", letters: "PQRS" },
  { digit: "8", letters: "TUV" },
  { digit: "9", letters: "WXYZ" },
];

const LONG_PRESS_MS = 500;

/** Controls that take typing themselves: fields, and widgets that hold a value. */
const FIELDS = [
  "input",
  "textarea",
  "select",
  '[contenteditable]:not([contenteditable="false"])',
  '[role="textbox"]',
  '[role="searchbox"]',
  '[role="combobox"]',
  '[role="spinbutton"]',
  '[role="slider"]',
];

/** Layers over the page: dialogs, drawers and popovers (all dialogs), menus and lists. */
const LAYERS = ['[role="dialog"]', '[role="alertdialog"]', '[role="menu"]', '[role="listbox"]'];

const OWNED = [...FIELDS, ...LAYERS].join(", ");
/** A layer that is open now. One that is animating out (data-state="closed") no longer counts. */
const OPEN_LAYER = ['[role="dialog"]', '[role="alertdialog"]', '[role="menu"]']
  .map((layer) => `${layer}:not([data-state="closed"])`)
  .join(", ");

/**
 * True when a key press or a paste belongs to something else than the keypad:
 * its target is inside a field or a layer, or a dialog, drawer, popover or menu
 * is open anywhere on the page (focus may not have moved into it yet).
 */
export function typedElsewhere(
  target: EventTarget | null,
  page: Pick<Document, "querySelector"> = document,
): boolean {
  const element = target as Partial<Element> | null;
  if (typeof element?.closest === "function" && element.closest(OWNED)) return true;
  return page.querySelector(OPEN_LAYER) !== null;
}

const keyBase =
  "squircle relative flex h-14 min-w-0 flex-col items-center justify-center bg-card text-foreground shadow-key outline-none select-none touch-manipulation transition-colors duration-150 hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 data-[lit=true]:bg-accent";

/**
 * A phone keypad. Physical digits, Backspace and Delete work too and light up
 * the matching key; paste works as well. Keys typed into a field, or while a
 * dialog, drawer, popover or menu is open, are left alone. Keys press with a
 * spring; the typed digits themselves do not animate.
 */
export function Keypad({
  onDigit,
  onBackspace,
  onClear,
  onPaste,
  onPlus,
  disabled = false,
  labels,
  className,
}: KeypadProps) {
  const [lit, setLit] = useState<string | null>(null);
  const handlers = useRef({ onDigit, onBackspace, onClear, onPaste, onPlus });
  const longPress = useRef<{ timer?: number; fired: boolean }>({ fired: false });

  useEffect(() => {
    handlers.current = { onDigit, onBackspace, onClear, onPaste, onPlus };
  });

  useEffect(() => {
    if (disabled) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (typedElsewhere(e.target)) return;
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        setLit(e.key);
        handlers.current.onDigit(e.key);
      } else if (e.key === "+" && handlers.current.onPlus) {
        e.preventDefault();
        setLit("0");
        handlers.current.onPlus();
      } else if (e.key === "Backspace") {
        e.preventDefault();
        setLit("backspace");
        handlers.current.onBackspace();
      } else if (e.key === "Delete") {
        e.preventDefault();
        setLit("clear");
        handlers.current.onClear();
      }
    }
    function onKeyUp() {
      setLit(null);
    }
    function onPasteEvent(e: ClipboardEvent) {
      if (!handlers.current.onPaste || e.defaultPrevented || typedElsewhere(e.target)) return;
      const text = e.clipboardData?.getData("text") ?? "";
      if (!text) return;
      e.preventDefault();
      handlers.current.onPaste(text);
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onKeyUp);
    window.addEventListener("paste", onPasteEvent);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onKeyUp);
      window.removeEventListener("paste", onPasteEvent);
    };
  }, [disabled]);

  useEffect(() => {
    const held = longPress.current;
    return () => window.clearTimeout(held.timer);
  }, []);

  /** Pointer handlers for a key that does something else when it is held. */
  function whenHeld(action: () => void) {
    const end = () => window.clearTimeout(longPress.current.timer);
    return {
      onPointerDown: (e: ReactPointerEvent) => {
        if (e.button !== 0) return;
        longPress.current.fired = false;
        window.clearTimeout(longPress.current.timer);
        longPress.current.timer = window.setTimeout(() => {
          longPress.current.fired = true;
          navigator.vibrate?.(8);
          action();
        }, LONG_PRESS_MS);
      },
      onPointerUp: end,
      onPointerLeave: end,
      onPointerCancel: end,
      onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    };
  }

  /** Runs the tap action unless this click ends a long press that already acted. */
  function unlessHeld(action: () => void) {
    return () => {
      if (longPress.current.fired) {
        longPress.current.fired = false;
        return;
      }
      action();
    };
  }

  const tap = { scale: 0.96 };

  return (
    <div
      role="group"
      aria-label={labels.group}
      data-slot="keypad"
      className={cn("grid grid-cols-3 gap-2", className)}
    >
      {DIGITS.map(({ digit, letters }) => (
        <m.button
          key={digit}
          type="button"
          disabled={disabled}
          data-lit={lit === digit}
          // The name holds everything the key shows: "2 ABC".
          aria-label={letters ? `${digit} ${letters}` : digit}
          className={keyBase}
          whileTap={tap}
          animate={{ scale: lit === digit ? 0.96 : 1 }}
          transition={press}
          onClick={() => onDigit(digit)}
        >
          <span className="font-mono text-2xl leading-7 nums">{digit}</span>{" "}
          {/* The space is not drawn. Without it the key reads "2ABC" to a checker and not "2 ABC". */}
          <span
            aria-hidden
            className="h-3 font-mono text-[10px] leading-3 font-medium tracking-[0.08em] text-muted-foreground"
          >
            {letters}
          </span>
        </m.button>
      ))}
      <m.button
        type="button"
        disabled={disabled}
        data-lit={lit === "clear"}
        className={cn(keyBase, "bg-transparent shadow-none hover:bg-accent/60")}
        whileTap={tap}
        animate={{ scale: lit === "clear" ? 0.96 : 1 }}
        transition={press}
        onClick={onClear}
      >
        <span className="text-[13px] leading-[18px] font-medium text-muted-foreground">
          {labels.clear}
        </span>
      </m.button>
      <m.button
        type="button"
        disabled={disabled}
        data-lit={lit === "0"}
        aria-label="0 +"
        className={keyBase}
        whileTap={tap}
        animate={{ scale: lit === "0" ? 0.96 : 1 }}
        transition={press}
        {...(onPlus ? whenHeld(() => handlers.current.onPlus?.()) : {})}
        onClick={unlessHeld(() => onDigit("0"))}
      >
        <span className="font-mono text-2xl leading-7 nums">0</span>{" "}
        <span aria-hidden className="h-3 font-mono text-[10px] leading-3 text-muted-foreground">
          +
        </span>
      </m.button>
      <m.button
        type="button"
        disabled={disabled}
        data-lit={lit === "backspace"}
        aria-label={labels.backspace}
        className={cn(keyBase, "bg-transparent shadow-none hover:bg-accent/60")}
        whileTap={tap}
        animate={{ scale: lit === "backspace" ? 0.96 : 1 }}
        transition={press}
        {...whenHeld(() => handlers.current.onClear())}
        onClick={unlessHeld(onBackspace)}
      >
        <Delete className="size-6 text-muted-foreground" strokeWidth={1.75} aria-hidden />
      </m.button>
    </div>
  );
}
