import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface SectionHeadingProps {
  /** Pass it to the Section's aria-labelledby. */
  id?: string;
  title: ReactNode;
  lead?: ReactNode;
  align?: "start" | "center";
  /** h1 takes the hero size; h2 and h3 take the section title size. */
  as?: "h1" | "h2" | "h3";
  /**
   * "wide" gives a short title room to stay on one line; the lead keeps its
   * reading width. The default keeps title and lead in one narrow column.
   */
  measure?: "narrow" | "wide";
  className?: string;
}

/**
 * A title and an optional lead line. There is no eyebrow label above it, and
 * no word in the title is coloured: both are deliberate.
 */
export function SectionHeading({
  id,
  title,
  lead,
  align = "start",
  as: Tag = "h2",
  measure = "narrow",
  className,
}: SectionHeadingProps) {
  return (
    <div
      data-slot="section-heading"
      className={cn(
        "flex flex-col",
        measure === "wide" ? "max-w-[880px]" : "max-w-[56ch]",
        Tag === "h1" ? "gap-5 md:gap-6" : "gap-4",
        align === "center" && "mx-auto items-center text-center",
        className,
      )}
    >
      <Tag
        id={id}
        className={cn(
          "font-semibold text-balance text-foreground",
          Tag === "h1"
            ? "text-[40px] leading-[44px] tracking-[-0.02em] md:text-[64px] md:leading-[68px]"
            : "text-[30px] leading-9 tracking-[-0.015em] md:text-[40px] md:leading-[46px]",
        )}
      >
        {title}
      </Tag>
      {lead && (
        <p
          className={cn(
            "text-lg leading-7 text-pretty text-muted-foreground md:text-xl md:leading-[30px]",
            measure === "wide" && "max-w-[48ch]",
          )}
        >
          {lead}
        </p>
      )}
    </div>
  );
}
