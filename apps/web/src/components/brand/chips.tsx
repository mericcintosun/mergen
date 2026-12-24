import type { Ref } from "react";
import { Wallet } from "lucide-react";
import { formatPhone, phoneForSpeech } from "@/lib/format";
import { cn } from "@/lib/utils";
import { DrawnCheck } from "./drawn-check";

export interface NumberChipProps {
  e164: string;
  ref?: Ref<HTMLSpanElement>;
  className?: string;
}

/** A phone number as a clay chip. Clay always means a phone number. */
export function NumberChip({ e164, ref, className }: NumberChipProps) {
  return (
    <span
      ref={ref}
      data-slot="number-chip"
      className={cn(
        "relative inline-flex h-8 items-center rounded-full bg-number-tint px-3 font-mono text-[15px] leading-5 font-medium whitespace-nowrap text-number-ink nums",
        className,
      )}
    >
      <span aria-hidden>{formatPhone(e164)}</span>
      <span className="sr-only">{phoneForSpeech(e164)}</span>
    </span>
  );
}

export interface WalletChipProps {
  /** Plain words, e.g. "Your demo wallet". Never an address. */
  label: string;
  showCheck?: boolean;
  /** Greyed out, e.g. after the number is unlinked. */
  muted?: boolean;
  ref?: Ref<HTMLSpanElement>;
  className?: string;
}

/** A wallet as a pine chip: a wallet glyph and a plain label. Pine always means a wallet. */
export function WalletChip({
  label,
  showCheck = false,
  muted = false,
  ref,
  className,
}: WalletChipProps) {
  return (
    <span
      ref={ref}
      data-slot="wallet-chip"
      className={cn(
        "relative inline-flex h-9 min-w-0 items-center gap-2 rounded-full pr-3.5 pl-1.5 text-[14px] leading-5 font-medium transition-colors duration-300",
        muted ? "bg-muted text-muted-foreground" : "bg-wallet-tint text-wallet-ink",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "grid size-6 shrink-0 place-items-center rounded-full transition-colors duration-300",
          muted ? "bg-background/70" : "bg-card/80",
        )}
      >
        <Wallet className="size-3.5" strokeWidth={2} />
      </span>
      {/* A long name is cut short before it leaves the card. */}
      <span className="truncate">{label}</span>
      {showCheck && <DrawnCheck size={14} className="-mr-0.5 shrink-0" />}
    </span>
  );
}
