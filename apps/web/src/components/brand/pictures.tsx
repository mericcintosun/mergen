import { picturesInWords, picturesOf } from "@mergenpay/core";
import { m } from "motion/react";
import { useLanguage } from "@/i18n";
import { settle } from "@/lib/motion";
import { cn } from "@/lib/utils";

export interface PicturesProps {
  /** What Stellar drew for the person who has the number (RecordInfo.mark). */
  mark: number;
  size?: "md" | "lg";
  /**
   * False for pictures that were there before the page: they are drawn in place, also in the
   * HTML of a page, instead of arriving one after another.
   */
  appear?: boolean;
  className?: string;
}

/**
 * A person's three pictures. The payer and the owner see the same three, and they stay the
 * same for as long as the number belongs to the same person, whatever wallet is behind it.
 * The only place in the interface where emoji are used: every device has them, people know
 * their names, and they look alike enough everywhere to compare.
 */
export function Pictures({ mark, size = "md", appear = true, className }: PicturesProps) {
  const language = useLanguage();
  return (
    <span
      role="img"
      aria-label={picturesInWords(mark, language)}
      data-slot="pictures"
      className={cn("flex shrink-0 items-center", size === "lg" ? "gap-2" : "gap-1.5", className)}
    >
      {picturesOf(mark).map((picture, i) => (
        <m.span
          // Another mark is another person: its pictures arrive as new ones.
          key={`${mark}-${i}`}
          aria-hidden
          title={picture[language]}
          initial={appear ? { opacity: 0, scale: 0.6 } : false}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ ...settle, delay: i * 0.06 }}
          className={cn(
            "grid place-items-center rounded-full bg-muted leading-none select-none",
            size === "lg" ? "size-12 text-[26px]" : "size-9 text-[19px]",
          )}
        >
          {picture.emoji}
        </m.span>
      ))}
    </span>
  );
}
