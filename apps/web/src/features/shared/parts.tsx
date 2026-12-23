/**
 * Small pieces used by more than one screen.
 */
import type { ReactNode, Ref } from "react";
import { useTranslation } from "react-i18next";
import { ArrowUpRight, CircleCheck, Phone } from "lucide-react";
import { cn } from "@/lib/utils";

/** The clay end of the "number to wallet" arc: clay always means a phone number. */
export function PhoneDot({ ref, muted = false }: { ref?: Ref<HTMLSpanElement>; muted?: boolean }) {
  return (
    <span
      ref={ref}
      aria-hidden
      className={cn(
        "relative grid size-9 shrink-0 place-items-center rounded-full transition-colors duration-300",
        muted ? "bg-muted text-muted-foreground" : "bg-number-tint text-number-ink",
      )}
    >
      <Phone className="size-4" strokeWidth={2} />
    </span>
  );
}

/** The empty wallet end of the arc when nothing is linked. */
export function EmptySlot({ ref }: { ref?: Ref<HTMLSpanElement> }) {
  return (
    <span
      ref={ref}
      aria-hidden
      className="relative size-9 shrink-0 rounded-full border-[1.5px] border-dashed border-input/70"
    />
  );
}

/**
 * The quiet line of a person's own number: whose word it is that the number is theirs. Shown
 * only when `confirmedByTelegram` says so. A made-up number has nobody's word, and no line.
 */
export function Confirmed({ className }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <span
      data-slot="confirmed"
      className={cn(
        "flex items-start gap-1.5 text-[13px] leading-[18px] text-muted-foreground",
        className,
      )}
    >
      <CircleCheck className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      <span className="min-w-0 text-pretty">{t("number.confirmed")}</span>
    </span>
  );
}

/** A small muted label, sentence case. */
export function Label({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn("text-[13px] leading-[18px] font-medium text-muted-foreground", className)}>
      {children}
    </span>
  );
}

/**
 * A payment's note: words someone else may have written, and anyone can read.
 * Always a plain text node (React escapes it), never a link, in its own
 * direction so right-to-left text cannot reorder what is around it.
 */
export function NoteText({ note, className }: { note: string; className?: string }) {
  return (
    <span dir="auto" className={cn("[overflow-wrap:anywhere]", className)}>
      {note}
    </span>
  );
}

/**
 * A small text link that opens one payment on a Stellar explorer in a new tab.
 * The words stay "View on Stellar"; `label` gives screen readers the longer name
 * that says which payment, starting with the same words.
 */
export function ViewOnStellar({
  href,
  label,
  className,
}: {
  href: string;
  label?: string;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      aria-label={label}
      className={cn(
        "inline-flex h-11 shrink-0 items-center gap-1 rounded-lg px-2 text-[14px] font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline",
        className,
      )}
    >
      {t("tray.receipt.view")}
      <ArrowUpRight className="size-3.5" aria-hidden />
    </a>
  );
}

/**
 * Every primary button looks the same at rest and reacts the same way: ink with
 * paper text and a 0.97 press. Hover keeps the same ink (like Hold to send), so
 * a button that appears under a resting cursor never turns grey.
 */
export const primaryClass =
  "h-12 w-full rounded-xl text-base font-semibold shadow-[inset_0_1px_0_rgb(255_255_255/0.08)] transition-[transform,opacity] duration-150 hover:bg-primary active:scale-[0.97] active:not-aria-[haspopup]:translate-y-0 disabled:opacity-40";
export const quietClass =
  "h-11 w-full rounded-xl text-[15px] transition-[background-color,transform] duration-150 active:scale-[0.97] active:not-aria-[haspopup]:translate-y-0";
