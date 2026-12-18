import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation } from "react-router";
import { withoutLanguage } from "@/i18n/languages";
import { LocalLink } from "@/i18n/local-link";
import { cn } from "@/lib/utils";
import { LogoMark } from "./logo-mark";

/** True once the page has scrolled further than `px`. */
function useScrolledPast(px: number) {
  const [past, setPast] = useState(false);
  useEffect(() => {
    const check = () => setPast(window.scrollY > px);
    check();
    window.addEventListener("scroll", check, { passive: true });
    return () => window.removeEventListener("scroll", check);
  }, [px]);
  return past;
}

export interface BrandLinkProps {
  /** Accessible name, for example "Mergen home". */
  label: string;
  onClick?: () => void;
  className?: string;
}

/**
 * The logo as a link home. The arc draws once when the header appears and
 * again when the pointer comes back to it.
 */
export function BrandLink({ label, onClick, className }: BrandLinkProps) {
  const { pathname } = useLocation();
  const [play, setPlay] = useState(0);
  const lastPlay = useRef(0);
  const replay = () => {
    // Let one drawing finish before the next starts.
    const now = Date.now();
    if (now - lastPlay.current < 900) return;
    lastPlay.current = now;
    setPlay((p) => p + 1);
  };
  return (
    <LocalLink
      to="/"
      aria-label={label}
      aria-current={withoutLanguage(pathname) === "/" ? "page" : undefined}
      onClick={onClick}
      onPointerEnter={replay}
      className={cn(
        "flex h-11 shrink-0 items-center rounded-xl pr-2 text-foreground transition-transform duration-150 active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100",
        className,
      )}
    >
      <LogoMark size={32} withWordmark animated play={play} />
    </LocalLink>
  );
}

export interface HeaderBarProps {
  /** Left: the logo, usually a BrandLink. */
  brand: ReactNode;
  /** Centre: the page links. Hidden below the md breakpoint. */
  center?: ReactNode;
  /** Right: the theme switch, a menu, a call to action. */
  actions?: ReactNode;
  className?: string;
}

/**
 * The bar at the top of every page, on the site and in the app.
 *
 * At the top of the page it is part of the paper: no surface, aligned with
 * the page column. Once the page scrolls it gathers into a floating strip of
 * card stock with a soft shadow, so it stays close without covering the page.
 * The outer box keeps one height, so nothing below it moves when it changes.
 * It keeps its place through page transitions (the "site-header" name in
 * components/site/site.css).
 */
export function HeaderBar({ brand, center, actions, className }: HeaderBarProps) {
  const condensed = useScrolledPast(16);
  return (
    <header
      data-slot="header-bar"
      data-condensed={condensed || undefined}
      style={{ viewTransitionName: "site-header" }}
      className={cn(
        "pointer-events-none sticky top-0 z-40 flex h-[72px] w-full items-center px-3 sm:px-6",
        className,
      )}
    >
      <div
        className={cn(
          "pointer-events-auto relative mx-auto flex w-full items-center justify-between gap-3 rounded-[28px]",
          "transition-[max-width,height,padding,background-color,box-shadow] duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none",
          condensed
            ? "h-14 max-w-[760px] bg-card pr-1.5 pl-3 shadow-lift dark:ring-1 dark:ring-white/[0.07]"
            : "h-[72px] max-w-[1120px] bg-transparent px-2 sm:px-0",
        )}
      >
        {brand}
        {center && (
          <div className="absolute top-1/2 left-1/2 hidden -translate-x-1/2 -translate-y-1/2 md:block">
            {center}
          </div>
        )}
        <div className="flex items-center gap-1.5">{actions}</div>
      </div>
    </header>
  );
}
