import type { KeyboardEvent, ReactNode } from "react";
import { Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { AnimatedNumber } from "./animated-number";

export interface AmountStepperProps {
  value: number;
  onChange: (v: number) => void;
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
 * Amount with minus/plus. The value is a spinbutton (arrow keys, Home, End);
 * digits roll with NumberFlow.
 */
export function AmountStepper({
  value,
  onChange,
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
  const set = (v: number) => onChange(roundTo(clamp(v, min, max), step));

  function onKeyDown(e: KeyboardEvent) {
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

  return (
    <div
      data-slot="amount-stepper"
      className={cn("flex items-center justify-between gap-3", className)}
    >
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label={labels.decrease}
        disabled={value <= min}
        onClick={() => set(value - step)}
        className="size-11 rounded-full bg-card shadow-key"
      >
        <Minus className="size-4" />
      </Button>
      <div className="flex min-w-0 items-center justify-center">
        <div
          role="spinbutton"
          tabIndex={0}
          aria-label={label}
          aria-valuenow={value}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuetext={valueText}
          onKeyDown={onKeyDown}
          className="rounded-xl px-2"
        >
          <AnimatedNumber
            value={value}
            format={format}
            className="font-mono text-[40px] leading-[44px] font-medium tracking-[-0.02em]"
          />
        </div>
        {unit}
      </div>
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label={labels.increase}
        disabled={value >= max}
        onClick={() => set(value + step)}
        className="size-11 rounded-full bg-card shadow-key"
      >
        <Plus className="size-4" />
      </Button>
    </div>
  );
}
