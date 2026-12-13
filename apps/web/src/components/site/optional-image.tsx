import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTheme } from "next-themes";
import { cn } from "@/lib/utils";

export interface OptionalImageProps {
  src: string;
  /** Empty for a decorative image. */
  alt: string;
  width: number;
  height: number;
  /** Drawn in code. Takes the picture's place if the file is missing, and on the dark look. */
  fallback: ReactNode;
  className?: string;
}

type Status = "loading" | "loaded" | "missing";

/**
 * A generated still with a code-drawn stand-in. The box keeps the image's
 * aspect ratio and is a quiet paper panel until the picture arrives, so
 * nothing shifts; the picture fades in over 300 ms (instantly under reduced
 * motion).
 *
 * The drawn figure is shown instead in two cases: the file is missing, or the
 * dark look is on (the stills are photographed on light paper, and the drawn
 * figures follow the theme). The root then carries `data-drawn`, so a caller
 * can style that case, for example `data-drawn:aspect-auto!`.
 */
export function OptionalImage({
  src,
  alt,
  width,
  height,
  fallback,
  className,
}: OptionalImageProps) {
  const [status, setStatus] = useState<Status>("loading");
  const ref = useRef<HTMLImageElement>(null);
  const dark = useTheme().resolvedTheme === "dark";

  useEffect(() => {
    setStatus("loading");
    const img = ref.current;
    // A cached image can finish before React attaches the load handler.
    if (img?.complete) setStatus(img.naturalWidth > 0 ? "loaded" : "missing");
  }, [src, dark]);

  const drawn = dark || status === "missing";

  return (
    <div
      data-slot="optional-image"
      data-status={status}
      data-drawn={drawn || undefined}
      className={cn(
        "relative grid",
        // The panel tone and hairline match the drawn figures' stage.
        !drawn && "bg-muted/70 ring-1 ring-border",
        className,
      )}
      style={{ aspectRatio: `${width} / ${height}` }}
    >
      {drawn ? (
        <div className="col-start-1 row-start-1 min-h-0">{fallback}</div>
      ) : (
        <img
          ref={ref}
          src={src}
          alt={alt}
          width={width}
          height={height}
          loading="lazy"
          decoding="async"
          onLoad={() => setStatus("loaded")}
          onError={() => setStatus("missing")}
          className={cn(
            "col-start-1 row-start-1 size-full rounded-[inherit] object-cover transition-opacity duration-300 motion-reduce:transition-none",
            status === "loaded" ? "opacity-100" : "opacity-0",
          )}
        />
      )}
    </div>
  );
}
