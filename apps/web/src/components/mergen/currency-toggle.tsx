import { ArrowUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface CurrencyToggleProps {
  /** The currency the amount is in, in plain words, e.g. "Dollars". */
  label: string;
  /** What a press does, for screen readers, e.g. "Paying in dollars. Change to XLM". */
  description: string;
  onToggle: () => void;
  disabled?: boolean;
  className?: string;
}

/** The name of the currency beside an amount. Pressing it changes to the other one. */
export function CurrencyToggle({
  label,
  description,
  onToggle,
  disabled = false,
  className,
}: CurrencyToggleProps) {
  return (
    <Button
      type="button"
      variant="ghost"
      data-slot="currency-toggle"
      aria-label={description}
      disabled={disabled}
      onClick={onToggle}
      className={cn(
        "h-11 gap-1 rounded-full px-3 text-[15px] font-medium text-muted-foreground disabled:opacity-100",
        className,
      )}
    >
      {label}
      <ArrowUpDown className="size-3.5" strokeWidth={2} aria-hidden />
    </Button>
  );
}
