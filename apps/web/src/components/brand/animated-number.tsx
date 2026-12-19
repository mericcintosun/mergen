import NumberFlow, { type Format } from "@number-flow/react";
import { useFormatLocale } from "@/i18n";
import { cn } from "@/lib/utils";

export interface AnimatedNumberProps {
  value: number;
  format?: Intl.NumberFormatOptions;
  suffix?: string;
  className?: string;
}

/**
 * Digits that roll when the value changes (NumberFlow), written as the language of the page
 * writes them (and, where its countries differ, as the device's own country does). Reduced motion is respected; screen readers get the plain formatted text.
 */
export function AnimatedNumber({ value, format, suffix, className }: AnimatedNumberProps) {
  const locale = useFormatLocale();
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
