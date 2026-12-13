import { useId } from "react";
import { X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export interface NoteFieldProps {
  value: string;
  /** The parent keeps the value inside the limit; this field shows whatever it is given. */
  onChange: (value: string) => void;
  /** The small button inside the field. The parent clears the note and hides the field. */
  onRemove: () => void;
  /** How much room is left, in words ("5 left"). Null while the limit is far away. */
  counter: string | null;
  /** True once nothing more fits: the counter is then also read out. */
  full?: boolean;
  autoFocus?: boolean;
  disabled?: boolean;
  labels: { label: string; placeholder: string; helper: string; remove: string };
  className?: string;
}

/**
 * One line of text that travels with a payment. A label, the input with a
 * small remove button, a counter that appears only near the limit, and one
 * sentence under it that says who can read the note.
 */
export function NoteField({
  value,
  onChange,
  onRemove,
  counter,
  full = false,
  autoFocus = false,
  disabled = false,
  labels,
  className,
}: NoteFieldProps) {
  const id = useId();
  const helpId = `${id}-help`;
  const countId = `${id}-count`;

  return (
    <div data-slot="note-field" className={cn("flex flex-col gap-1.5", className)}>
      <div className="flex items-baseline justify-between gap-3">
        <label
          htmlFor={id}
          className="text-[13px] leading-[18px] font-medium text-muted-foreground"
        >
          {labels.label}
        </label>
        {counter !== null && (
          <span
            id={countId}
            className={cn(
              "text-[13px] leading-[18px] nums",
              full ? "font-medium text-foreground" : "text-muted-foreground",
            )}
          >
            {counter}
          </span>
        )}
      </div>
      <div className="relative">
        <Input
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            // One line: Enter finishes the note and puts the on-screen keyboard away.
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          placeholder={labels.placeholder}
          aria-describedby={counter !== null ? `${helpId} ${countId}` : helpId}
          autoFocus={autoFocus}
          disabled={disabled}
          autoComplete="off"
          enterKeyHint="done"
          className="h-11 rounded-xl bg-card pr-11 pl-3.5 text-base md:text-[15px] dark:bg-card"
        />
        <button
          type="button"
          aria-label={labels.remove}
          onClick={onRemove}
          disabled={disabled}
          className="absolute top-0 right-0 grid size-11 place-items-center rounded-xl text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50"
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>
      <p id={helpId} className="text-[13px] leading-[18px] text-pretty text-muted-foreground">
        {labels.helper}
      </p>
      <span role="status" className="sr-only">
        {full ? counter : ""}
      </span>
    </div>
  );
}
