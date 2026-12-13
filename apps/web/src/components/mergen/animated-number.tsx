import NumberFlow, { type Format } from "@number-flow/react";
import { cn } from "@/lib/utils";

export interface AnimatedNumberProps {
  value: number;
  format?: Intl.NumberFormatOptions;
  locale: string;
  suffix?: string;
  className?: string;
}

/**
 * Digits that roll when the value changes (NumberFlow). Reduced motion is
 * respected; screen readers get the plain formatted text.
 */
export function AnimatedNumber({ value, format, locale, suffix, className }: AnimatedNumberProps) {
  const text = `${new Intl.NumberFormat(locale, format).format(value)}${suffix ?? ""}`;
  return (
    <span data-slot="animated-number" className={cn("inline-flex nums", className)}>
      <span className="sr-only">{text}</span>
      <NumberFlow
        aria-hidden
        value={value}
        locales={locale}
        // NumberFlow accepts the standard and compact notations only.
        format={format as Format | undefined}
        suffix={suffix}
        respectMotionPreference
        willChange
      />
    </span>
  );
}
