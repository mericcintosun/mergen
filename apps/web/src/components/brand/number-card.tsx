import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import NumberFlow from "@number-flow/react";
import { m } from "motion/react";
import { morph } from "@/lib/motion";
import { phoneForSpeech, phoneParts } from "@/lib/format";
import { cn } from "@/lib/utils";

export type NumberCardState = "placeholder" | "dealing" | "owned" | "revoked";

export interface NumberCardProps {
  e164?: string | null;
  state: NumberCardState;
  /** It will be the person's own number: nothing about it can be said before it is known. */
  own?: boolean;
  chips?: ReactNode;
  footer?: ReactNode;
  layoutId?: string;
  numberRef?: Ref<HTMLElement>;
  children?: ReactNode;
  className?: string;
}

/** The demo range shown before a number is dealt (fictional UK range). */
const PLACEHOLDER = { code: "+44", groups: ["7700", "900"], hidden: "···" };
const OWN_PLACEHOLDER = { code: "+", groups: [], hidden: "··· ··· ···" };

const ROLL_STAGGER_MS = 90;

/** One digit group. When it first appears after the placeholder it rolls in from zeros. */
function RollingGroup({
  digits,
  rollIn,
  index,
}: {
  digits: string;
  rollIn: boolean;
  index: number;
}) {
  const target = Number(digits);
  const [value, setValue] = useState(rollIn ? 0 : target);
  useEffect(() => {
    if (!rollIn) {
      setValue(target);
      return;
    }
    const t = window.setTimeout(() => setValue(target), 40 + index * ROLL_STAGGER_MS);
    return () => window.clearTimeout(t);
  }, [target, rollIn, index]);
  return (
    <NumberFlow
      value={value}
      format={{ useGrouping: false, minimumIntegerDigits: digits.length }}
      respectMotionPreference
      aria-hidden
    />
  );
}

/**
 * The contact card: card stock with an index tab (the calling code), faint
 * index-card rules, layered warm shadows. Owned cards are raised; revoked
 * cards are desaturated and their text greys out.
 *
 * The rules are ruled paper: text sits just above a rule, never across one. The
 * first rule is 5 px under the number's baseline and the rest follow every
 * 28 px, down to the footer's dashed line (the footer itself is a blank stub)
 * or to the bottom of the card. The last 8 px above either stay clear.
 *
 * Measured from the bottom edge of the number row, "B": rules at B-7, B+21,
 * B+49, B+77 ... and children start at B+21. That places the two bodies the
 * app puts here: a 36 px line of 15/22 text has its baseline 5 px above the
 * rule at B+49, and a 36 px row of chips under 20 px of space stands on the
 * rule at B+77. A body of another height still works, but look at it: a rule
 * must not run through a line of text.
 */
export function NumberCard({
  e164,
  state,
  own,
  chips,
  footer,
  layoutId,
  numberRef,
  children,
  className,
}: NumberCardProps) {
  // Roll the digits in only when the number arrives after the placeholder.
  const hadNumber = useRef(Boolean(e164));
  const rollIn = Boolean(e164) && !hadNumber.current;
  useEffect(() => {
    if (e164) hadNumber.current = true;
  }, [e164]);

  const parts = e164 ? phoneParts(e164) : null;
  const placeholder = own ? OWN_PLACEHOLDER : PLACEHOLDER;
  const code = parts?.code ?? placeholder.code;

  return (
    <m.section
      layout={layoutId ? true : undefined}
      layoutId={layoutId}
      transition={morph}
      data-slot="number-card"
      data-state={state}
      className={cn(
        "relative mt-[22px] rounded-[20px] bg-card text-card-foreground transition-[box-shadow,filter,color] duration-300",
        state === "owned" ? "shadow-lift" : "shadow-card",
        // Greyed out by colour, not by opacity: fading the whole card would take
        // the small text inside it (the tab, a chip) under 4.5:1.
        state === "revoked" && "text-muted-foreground saturate-0",
        className,
      )}
    >
      {/* Index tab on the top edge: the calling code. */}
      <div
        aria-hidden
        className={cn(
          "absolute -top-[22px] left-6 flex h-[22px] items-center rounded-t-[10px] bg-card px-3 font-mono text-xs leading-4 font-medium shadow-card [clip-path:inset(-6px_-6px_0_-6px)] nums",
          state === "revoked" ? "text-muted-foreground" : "text-number-ink",
        )}
      >
        {code}
      </div>

      {/* A size container: the number is sized from the room this card gives it, not from the
          window, so it stays on one line in a narrow column too. A demo number is 8.35em wide
          (13 digits and signs at 0.58em, three gaps at 0.27em), so 11.4cqw leaves it 5% of air. */}
      <div className="@container rounded-[20px] px-5 pt-5 sm:px-6">
        {chips && <div className="mb-3 flex flex-wrap items-center gap-2">{chips}</div>}

        <p
          ref={numberRef as Ref<HTMLParagraphElement>}
          className="flex flex-wrap items-baseline gap-x-[0.45ch] font-mono text-[clamp(20px,11.4cqw,32px)] leading-10 font-medium tracking-[-0.02em] whitespace-nowrap nums"
        >
          {parts && e164 ? (
            <>
              <span className="sr-only">{phoneForSpeech(e164)}</span>
              <span aria-hidden className="text-muted-foreground">
                {parts.code}
              </span>
              {parts.groups.map((g, i) => (
                <span
                  key={i}
                  aria-hidden
                  className={cn(state === "revoked" && "line-through decoration-1")}
                >
                  <RollingGroup digits={g} rollIn={rollIn} index={i} />
                </span>
              ))}
            </>
          ) : (
            <span aria-hidden className="contents">
              <span className="text-muted-foreground">{placeholder.code}</span>
              {/* Drawn by the same component as a real number's digits, so the row is as
                  tall and its baseline as low with a number as without one: the card and
                  the rules under the row stay put when the number arrives. */}
              {placeholder.groups.map((g, i) => (
                <span key={g}>
                  <RollingGroup digits={g} rollIn={false} index={i} />
                </span>
              ))}
              <span className="text-muted-foreground/70">{placeholder.hidden}</span>
              {/* A row of dots alone would be lower: this one digit is there and not seen. */}
              {own && (
                <span className="invisible w-0">
                  <RollingGroup digits="0" rollIn={false} index={0} />
                </span>
              )}
            </span>
          )}
        </p>

        {/* The ruled part: from just under the number to the footer's line, or to the bottom of the card. */}
        <div className="relative isolate pb-5">
          <div
            aria-hidden
            className={cn(
              "pointer-events-none absolute -inset-x-5 -top-[7px] bottom-2 -z-10 bg-foreground [mask-image:repeating-linear-gradient(to_bottom,black_0_1px,transparent_1px_28px)] opacity-(--rule-opacity) sm:-inset-x-6",
              // At the bottom of the card the rules stay inside its round corners.
              !footer && "rounded-b-[12px]",
            )}
          />
          {children && <div className="pt-[21px]">{children}</div>}
        </div>

        {footer && <div className="border-t border-dashed border-border pt-4 pb-5">{footer}</div>}
      </div>
    </m.section>
  );
}
