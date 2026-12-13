import { useLayoutEffect, useRef, type ReactNode, type Ref } from "react";
import type { CountryCode } from "libphonenumber-js";
import { ChevronDown } from "lucide-react";
import { callingCode, nationalGroups } from "@/lib/format";
import { cn } from "@/lib/utils";
import { DrawnCheck } from "./drawn-check";
import { Flag } from "./flag";

export interface NumberDisplayProps {
  country: CountryCode;
  national: string;
  onCountryClick: () => void;
  placeholder: string;
  numberRef?: Ref<HTMLElement>;
  /**
   * Optional replacement for the built-in country button, e.g. a
   * <CountryPicker trigger={<CountryButton ... />} />.
   */
  countrySlot?: ReactNode;
  /**
   * Pass it to keep room for a small check at the end of the field: true shows
   * the check (the number is complete), false keeps the room empty. Leave it
   * out and the digits use the full width.
   */
  valid?: boolean;
  className?: string;
}

export interface CountryButtonProps extends React.ComponentProps<"button"> {
  country: CountryCode;
}

/** The country button: flag, calling code, chevron. Pass an aria-label that names the country. */
export function CountryButton({ country, className, ...props }: CountryButtonProps) {
  return (
    <button
      type="button"
      className={cn(
        "group/country inline-flex h-11 shrink-0 items-center gap-2 rounded-xl bg-muted pr-2.5 pl-3 font-mono text-[15px] leading-5 font-medium text-foreground transition-colors enabled:hover:bg-accent aria-expanded:bg-accent",
        className,
      )}
      {...props}
    >
      <Flag country={country} />
      <span className="nums">{callingCode(country)}</span>
      <ChevronDown
        aria-hidden
        className="size-3.5 text-muted-foreground transition-transform duration-200 group-aria-expanded/country:rotate-180 motion-reduce:transition-none"
      />
    </button>
  );
}

/** Type sizes for the digits, largest first. The first one that fits is used. */
const SIZES = [26, 24, 22, 20, 18, 16];

/**
 * The number being typed, formatted live in groups. Typed digits do not
 * animate. A static caret marks the end; nothing blinks.
 *
 * The digits just typed stay visible however long the number gets: the type
 * steps down until the number fits, and below the smallest step the row keeps
 * its end in view (the start fades out on the left).
 */
export function NumberDisplay({
  country,
  national,
  onCountryClick,
  placeholder,
  numberRef,
  countrySlot,
  valid,
  className,
}: NumberDisplayProps) {
  const groups = nationalGroups(country, national);
  const empty = groups.length === 0;
  const text = groups.join(" ");

  const boxRef = useRef<HTMLSpanElement>(null);
  const rowRef = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const box = boxRef.current;
    const row = rowRef.current;
    if (!box || !row) return;

    const fit = () => {
      if (empty) {
        // The placeholder has its own size: nothing to fit.
        row.style.fontSize = "";
        box.scrollLeft = 0;
        box.removeAttribute("data-clipped");
        return;
      }
      for (const size of SIZES) {
        row.style.fontSize = `${size}px`;
        if (row.offsetWidth <= box.clientWidth) break;
      }
      const clipped = row.offsetWidth > box.clientWidth;
      box.scrollLeft = clipped ? row.offsetWidth : 0;
      box.toggleAttribute("data-clipped", clipped);
    };

    fit();
    // The room changes with the window and with the country button's width;
    // the digits change width once the mono font has loaded.
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    const fonts = document.fonts;
    fonts.addEventListener("loadingdone", fit);
    return () => {
      observer.disconnect();
      fonts.removeEventListener("loadingdone", fit);
    };
  }, [text, empty]);

  return (
    <div data-slot="number-display" className={cn("flex min-w-0 items-center gap-3", className)}>
      {countrySlot ?? <CountryButton country={country} onClick={onCountryClick} />}
      <output
        ref={numberRef as Ref<HTMLOutputElement>}
        aria-live="off"
        className="flex h-8 min-w-0 flex-1 items-center gap-2"
      >
        <span
          ref={boxRef}
          className="block min-w-0 flex-1 overflow-hidden data-clipped:[mask-image:linear-gradient(to_right,transparent,black_1.5rem)]"
        >
          <span
            ref={rowRef}
            className={cn(
              "inline-flex h-8 items-center gap-[0.45ch] align-top font-mono text-[26px] leading-none tracking-[-0.01em] whitespace-nowrap nums",
              empty && "text-muted-foreground",
            )}
          >
            {empty ? (
              <span className="text-[17px] leading-6 tracking-normal">{placeholder}</span>
            ) : (
              groups.map((g, i) => <span key={i}>{g}</span>)
            )}
            <span
              aria-hidden
              className="ml-px h-[1.08em] min-h-5 w-[2px] shrink-0 rounded-full bg-foreground/50"
            />
          </span>
        </span>
        {valid !== undefined && (
          <span
            aria-hidden
            data-slot="number-valid"
            data-valid={valid}
            className="grid size-5 shrink-0 place-items-center text-muted-foreground"
          >
            {valid && <DrawnCheck size={18} />}
          </span>
        )}
      </output>
    </div>
  );
}
