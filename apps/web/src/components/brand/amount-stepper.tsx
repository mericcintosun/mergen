import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useFormatLocale } from "@/i18n";
import { cn } from "@/lib/utils";
import { AnimatedNumber } from "./animated-number";

export interface AmountStepperProps {
  value: number;
  onChange: (v: number) => void;
  /** Whether more than `max` was typed just now. The field has `max` then. */
  onTooMuch?: (tooMuch: boolean) => void;
  min: number;
  max: number;
  step: number;
  /** How the number is written, e.g. with a dollar sign. */
  format?: Intl.NumberFormatOptions;
  /** What stands beside the number: the currency, or a control that changes it. */
  unit?: ReactNode;
  /** What the number is, for screen readers. */
  label: string;
  /** The amount in words, e.g. "5 XLM". */
  valueText: string;
  labels: { increase: string; decrease: string };
  className?: string;
}

function clamp(v: number, min: number, max: number) {
  return Math.min(max, Math.max(min, v));
}

/** Round to the step's precision so 0.1 + 0.2 never shows as 0.30000000000000004. */
function roundTo(v: number, step: number) {
  const decimals = (String(step).split(".")[1] ?? "").length;
  return Number(v.toFixed(decimals));
}

/**
 * What the field keeps of what was typed or pasted into it: the first whole number, and never
 * more than the most there can be, so that nobody types an amount that is not the one taken.
 * A dot or a comma stays and ends the number: "2.5" is 2 that way, and not 25.
 */
export function typedAmount(text: string, max: number): string {
  const [found] = /\d+[.,]?|[.,]/.exec(text) ?? [""];
  if (found === "") return "";
  return isTooMuch(text, max) ? String(max) : `${wholeOf(found)}${found.replace(/\d+/, "")}`;
}

/** The first whole number in what was typed. */
const wholeOf = (text: string): number => parseInt(/\d+/.exec(text)?.[0] ?? "", 10) || 0;

/** Whether it is more than the most there can be. */
const isTooMuch = (text: string, max: number): boolean => wholeOf(text) > max;

/** What is written before and after the digits, e.g. "$" before them. */
function around(locale: string, format: Intl.NumberFormatOptions | undefined, value: number) {
  const parts = new Intl.NumberFormat(locale, format).formatToParts(value);
  const at = parts.findIndex((part) => part.type === "integer");
  const join = (some: typeof parts) => some.map((part) => part.value).join("");
  return { before: join(parts.slice(0, at)), after: join(parts.slice(at + 1)) };
}

const numberClass = "font-mono text-[40px] leading-[44px] font-medium tracking-[-0.02em]";

/** The line under the number: dotted while it can be tapped, solid while it is being typed. */
const lineClass =
  "relative after:pointer-events-none after:absolute after:inset-x-2 after:bottom-1.5 after:border-b-2";

/**
 * Amount with minus/plus. The value is a spinbutton (arrow keys, Home, End);
 * digits roll with NumberFlow.
 *
 * It can also be typed: a tap, Enter or a digit turns it into a field. What is typed counts at
 * once, not when the field is left: a phone may keep the field focused while another button is
 * pressed. Enter or leaving the field ends the typing. Escape, or a field left empty, brings
 * the amount from before back.
 */
export function AmountStepper({
  value,
  onChange,
  onTooMuch,
  min,
  max,
  step,
  format,
  unit,
  label,
  valueText,
  labels,
  className,
}: AmountStepperProps) {
  const locale = useFormatLocale();
  /** What stands in the field, or null while nothing is being typed. */
  const [typed, setTyped] = useState<string | null>(null);
  const valueRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  /** The amount from before the typing. */
  const was = useRef(value);

  const fit = (v: number) => roundTo(clamp(v, min, max), step);

  /** Plus, minus and the keys: from the amount as it stands, also while it is being typed. */
  function set(v: number) {
    const next = fit(v);
    if (typed !== null) setTyped(String(next));
    onTooMuch?.(false);
    onChange(next);
  }

  function type(text: string) {
    const next = typedAmount(text, max);
    setTyped(next);
    onTooMuch?.(isTooMuch(text, max));
    onChange(next === "" ? was.current : fit(parseInt(next, 10)));
  }

  /** Turns the number into a field. A digit that was pressed replaces it, else all of it is selected. */
  function open(digit?: string) {
    was.current = value;
    // Drawn at once: a phone shows its keyboard only for a focus that is part of the tap itself.
    flushSync(() => (digit === undefined ? setTyped(String(value)) : type(digit)));
    const field = fieldRef.current;
    field?.focus();
    field?.setSelectionRange(digit === undefined ? 0 : field.value.length, field.value.length);
  }

  /** Ends the typing from the keyboard. The focus stays here: the next digit is meant for this too. */
  function close() {
    flushSync(() => setTyped(null));
    valueRef.current?.focus({ preventScroll: true });
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Enter" || /^\d$/.test(e.key)) {
      e.preventDefault();
      open(e.key === "Enter" ? undefined : e.key);
      return;
    }
    const map: Record<string, number> = {
      ArrowUp: value + step,
      ArrowRight: value + step,
      ArrowDown: value - step,
      ArrowLeft: value - step,
      PageUp: value + step * 10,
      PageDown: value - step * 10,
      Home: min,
      End: max,
    };
    const next = map[e.key];
    if (next === undefined) return;
    e.preventDefault();
    set(next);
  }

  /** In the field, left, right, Home and End move between the digits, as in every field. */
  function onFieldKeyDown(e: KeyboardEvent) {
    if (e.key === "Enter") {
      e.preventDefault();
      close();
    } else if (e.key === "Escape") {
      e.preventDefault();
      onTooMuch?.(false);
      onChange(was.current);
      close();
    } else if (["ArrowUp", "ArrowDown", "PageUp", "PageDown"].includes(e.key)) {
      e.preventDefault();
      const by = e.key.startsWith("Page") ? step * 10 : step;
      set(value + (e.key.endsWith("Up") ? by : -by));
    }
  }

  const spin = {
    role: "spinbutton",
    "aria-label": label,
    "aria-valuenow": value,
    "aria-valuemin": min,
    "aria-valuemax": max,
    "aria-valuetext": valueText,
  } as const;
  const sign = around(locale, format, value);

  return (
    <div
      data-slot="amount-stepper"
      // The buttons stay beside the number when the currency has to go under it.
      className={cn("flex items-start justify-between gap-3", className)}
    >
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label={labels.decrease}
        disabled={value <= min}
        onClick={() => set(value - step)}
        className="mt-2 size-11 rounded-full bg-card shadow-key"
      >
        <Minus className="size-4" />
      </Button>
      <div className="flex min-w-0 flex-wrap items-center justify-center">
        {typed === null ? (
          <div
            {...spin}
            ref={valueRef}
            tabIndex={0}
            onKeyDown={onKeyDown}
            onClick={() => open()}
            className={cn(
              lineClass,
              "cursor-text rounded-xl px-2 after:border-dotted after:border-input after:transition-colors hover:after:border-muted-foreground",
            )}
          >
            <AnimatedNumber value={value} format={format} className={numberClass} />
          </div>
        ) : (
          <div
            className={cn(
              lineClass,
              "flex h-15 items-center px-2 whitespace-pre after:border-solid after:border-foreground",
              numberClass,
            )}
          >
            <span aria-hidden>{sign.before}</span>
            <input
              {...spin}
              ref={fieldRef}
              type="text"
              inputMode="numeric"
              enterKeyHint="done"
              autoComplete="off"
              value={typed}
              onChange={(e) => type(e.target.value)}
              onKeyDown={onFieldKeyDown}
              onBlur={() => setTyped(null)}
              // As wide as what is in it, and a little for the caret.
              style={{ width: `calc(${Math.max(typed.length, 1)}ch + 2px)` }}
              className="bg-transparent p-0 nums outline-none"
            />
            <span aria-hidden>{sign.after}</span>
          </div>
        )}
        {/* It counts for less than its height, so that under the number it stands close to it. */}
        <div className="-my-2 flex items-center">{unit}</div>
      </div>
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label={labels.increase}
        disabled={value >= max}
        onClick={() => set(value + step)}
        className="mt-2 size-11 rounded-full bg-card shadow-key"
      >
        <Plus className="size-4" />
      </Button>
    </div>
  );
}
