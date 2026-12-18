import { useId } from "react";
import { m } from "motion/react";
import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui";
import { snap } from "@/lib/motion";
import { cn } from "@/lib/utils";

export interface ChoiceProps<T extends string> {
  /** What is being chosen, for a screen reader. */
  label: string;
  options: readonly { id: T; label: string }[];
  /** Null while nothing has been chosen. After the first press one option always is. */
  value: T | null;
  onChange: (value: T) => void;
  /** Stacks the options where the row would be too narrow for their words. */
  stacked?: string;
  className?: string;
}

/**
 * A choice between a few states of a figure: the app's segmented control, for pictures. The
 * highlight slides to what was pressed, and the arrow keys move between the options.
 */
export function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
  stacked,
  className,
}: ChoiceProps<T>) {
  const id = useId();
  return (
    <ToggleGroupPrimitive.Root
      type="single"
      aria-label={label}
      value={value ?? ""}
      // Radix sends an empty string when the chosen option is pressed again.
      onValueChange={(next) => next && onChange(next as T)}
      className={cn(
        "flex w-fit gap-1 rounded-[24px] bg-foreground/[0.06] p-1 dark:bg-foreground/[0.05]",
        stacked,
        className,
      )}
    >
      {options.map((option) => {
        const chosen = option.id === value;
        return (
          <ToggleGroupPrimitive.Item
            key={option.id}
            value={option.id}
            className={cn(
              "relative flex min-h-11 cursor-pointer items-center justify-center rounded-[20px] px-4 text-center text-[14px] leading-5 font-medium transition-colors duration-200",
              chosen ? "text-foreground" : "text-muted-foreground hover:text-foreground",
              // Nothing pressed yet: each option looks like the button it is.
              value === null && "bg-card text-foreground shadow-key dark:bg-foreground/[0.1]",
            )}
          >
            {chosen && (
              <m.span
                aria-hidden
                layoutId={id}
                transition={snap}
                className="absolute inset-0 rounded-[20px] bg-card shadow-key dark:bg-foreground/[0.13]"
              />
            )}
            <span className="relative">{option.label}</span>
          </ToggleGroupPrimitive.Item>
        );
      })}
    </ToggleGroupPrimitive.Root>
  );
}
