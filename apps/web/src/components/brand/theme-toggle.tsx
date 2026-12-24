import { useEffect, useId, useRef } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { useTheme } from "next-themes";
import { m, useReducedMotion } from "motion/react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Look = "light" | "dark";

/** Class on <html> while the look is changing: see the rules in index.css. */
const SWITCH_CLASS = "theme-switch";
const REVEAL_MS = 520;
const REVEAL_EASE = "cubic-bezier(0.32, 0.72, 0, 1)";

/** The change of look that started last. An earlier one that ends late leaves the page alone. */
let latest: ViewTransition | null = null;

/**
 * Changes the look. Where the browser can, the new look opens as a circle
 * from the point that was pressed; otherwise (and under reduced motion) it
 * changes at once. A press during the animation ends it (lib/press-through.ts),
 * so a second change can start before the first has finished.
 */
function switchLook(next: Look, apply: (look: Look) => void, from: { x: number; y: number }) {
  const root = document.documentElement;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce || typeof document.startViewTransition !== "function") {
    apply(next);
    return;
  }
  const radius = Math.hypot(
    Math.max(from.x, window.innerWidth - from.x),
    Math.max(from.y, window.innerHeight - from.y),
  );
  root.classList.add(SWITCH_CLASS);
  const transition = document.startViewTransition(() => {
    flushSync(() => apply(next));
    // next-themes sets the class in an effect; make sure the snapshot sees the new look.
    root.classList.toggle("dark", next === "dark");
    root.style.colorScheme = next;
  });
  latest = transition;
  transition.ready
    .then(() => {
      if (latest !== transition) return;
      root.animate(
        {
          clipPath: [
            `circle(0px at ${from.x}px ${from.y}px)`,
            `circle(${radius}px at ${from.x}px ${from.y}px)`,
          ],
        },
        {
          duration: REVEAL_MS,
          easing: REVEAL_EASE,
          pseudoElement: "::view-transition-new(root)",
        },
      );
    })
    .catch(() => undefined);
  const done = () => {
    if (latest !== transition) return;
    latest = null;
    root.classList.remove(SWITCH_CLASS);
  };
  transition.finished.then(done, done);
}

const RAYS = [0, 45, 90, 135, 180, 225, 270, 315];

/**
 * A sun that closes into a crescent moon. Its circles are moved and scaled: their place and size
 * as numbers (cx, cy, r) would go into a style, and Safari does not take them from there.
 */
function SunMoon({ dark }: { dark: boolean }) {
  const maskId = useId();
  const reduce = useReducedMotion();
  const spring = reduce
    ? { duration: 0 }
    : ({ type: "spring", visualDuration: 0.45, bounce: 0.2 } as const);
  return (
    <svg
      data-slot="look-icon"
      viewBox="0 0 24 24"
      width="20"
      height="20"
      aria-hidden
      className="size-5"
    >
      <mask id={maskId}>
        <rect width="24" height="24" fill="white" />
        <m.circle
          cx="16.5"
          cy="7.5"
          r="7"
          fill="black"
          initial={false}
          animate={{ x: dark ? 0 : 10.5, y: dark ? 0 : -10.5 }}
          transition={spring}
        />
      </mask>
      <g mask={`url(#${maskId})`}>
        <m.circle
          cx="12"
          cy="12"
          r="8"
          fill="currentColor"
          initial={false}
          animate={{ scale: dark ? 1 : 0.55 }}
          transition={spring}
          style={{ transformOrigin: "12px 12px", transformBox: "view-box" }}
        />
      </g>
      <m.g
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        initial={false}
        animate={{ opacity: dark ? 0 : 1, rotate: dark ? -40 : 0, scale: dark ? 0.6 : 1 }}
        transition={spring}
        style={{ transformOrigin: "12px 12px", transformBox: "view-box" }}
      >
        {RAYS.map((deg) => (
          <line key={deg} x1="12" y1="2.6" x2="12" y2="4.4" transform={`rotate(${deg} 12 12)`} />
        ))}
      </m.g>
    </svg>
  );
}

export interface ThemeToggleProps {
  className?: string;
}

/**
 * The light and dark switch, in every header. One round button: the sun
 * closes into a moon, and the new look opens from the button. The choice is
 * remembered on this device. Paper and ink stays the look for a first visit.
 */
export function ThemeToggle({ className }: ThemeToggleProps) {
  const { t } = useTranslation();
  const { resolvedTheme, setTheme } = useTheme();
  const dark = resolvedTheme === "dark";
  const ref = useRef<HTMLButtonElement>(null);
  const label = dark ? t("shell.theme.toLight") : t("shell.theme.toDark");

  const toggle = () => {
    const rect = ref.current?.getBoundingClientRect();
    const from = rect
      ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
      : { x: window.innerWidth / 2, y: 0 };
    switchLook(dark ? "light" : "dark", setTheme, from);
  };

  return (
    <Button
      ref={ref}
      type="button"
      variant="ghost"
      aria-label={label}
      data-hint={label}
      onClick={toggle}
      className={cn(
        "size-11 rounded-full text-foreground/80 hover:bg-foreground/[0.06] hover:text-foreground",
        className,
      )}
    >
      <SunMoon dark={dark} />
    </Button>
  );
}

/**
 * Keeps the browser's own chrome (the phone status bar, the tab strip) in the
 * colour of the page. Render it once, inside the theme provider.
 */
export function ThemeColorMeta() {
  const { resolvedTheme } = useTheme();
  useEffect(() => {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (!meta || !resolvedTheme) return;
    // The page colours of index.css. Not read from the page: this runs before the class changes.
    meta.setAttribute("content", resolvedTheme === "dark" ? "#121314" : "#f5f3ee");
  }, [resolvedTheme]);
  return null;
}
