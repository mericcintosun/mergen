import { useState } from "react";
import type { CountryCode } from "libphonenumber-js";
import { Globe } from "lucide-react";
import { cn } from "@/lib/utils";

export interface FlagProps {
  country: CountryCode;
  className?: string;
}

/**
 * Where a country's flag is served from: apps/web/public/flags, one SVG per
 * country, copied there from the country-flag-icons package by
 * scripts/copy-flags.mjs. Same origin, nothing is fetched from anyone else.
 */
export function flagSrc(country: CountryCode): string {
  return `${import.meta.env.BASE_URL}flags/${country}.svg`;
}

const box = "h-4 w-6 shrink-0 rounded-[3px]";

/**
 * A small country flag, 3:2. An SVG file, not an emoji (emoji flags do not
 * render on Windows). A 3 px radius and a hairline ring keep a white flag from
 * melting into the paper. A country without a file gets a quiet globe.
 * Decorative: the country's name or calling code always sits next to it.
 */
export function Flag({ country, className }: FlagProps) {
  // The country whose file failed to load, so a later country gets a fresh try.
  const [failed, setFailed] = useState<CountryCode | null>(null);

  if (failed === country) {
    return (
      <span
        aria-hidden
        data-slot="flag"
        className={cn(box, "inline-grid place-items-center bg-muted", className)}
      >
        <Globe className="size-3 text-muted-foreground" strokeWidth={1.75} />
      </span>
    );
  }

  return (
    <img
      src={flagSrc(country)}
      alt=""
      width={24}
      height={16}
      loading="lazy"
      decoding="async"
      draggable={false}
      data-slot="flag"
      onError={() => setFailed(country)}
      className={cn(
        box,
        "bg-muted object-cover outline-1 -outline-offset-1 outline-foreground/15",
        className,
      )}
    />
  );
}
