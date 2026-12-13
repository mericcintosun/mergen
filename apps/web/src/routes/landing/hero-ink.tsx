/**
 * The ink the landing hero is set on.
 *
 * It is one very large disc. Its lower-left edge is the arc the paper of the
 * page rises under, so the first screen reads as ink with a corner of paper
 * and the next section arrives on paper. The disc hangs from the point of its
 * edge nearest the hero text, a little steeper at the top of the page, and
 * settles as the page scrolls: the paper comes up faster than the page does.
 * Scrolling is the only thing that moves it, and under reduced motion it does
 * not move at all.
 *
 * The shape, its sizes and the scroll timeline are in the "Landing hero" part
 * of index.css. This file adds the two things CSS cannot do alone.
 */
import { useEffect, useRef, type RefObject } from "react";
import { useTheme } from "next-themes";

/** The hero's ink and the page's paper in the paper look (index.css). */
const INK = "#121314";
const PAPER = "#f5f3ee";

/** How far down the page the top of the window still has ink under it. */
function inkUnderTop(text: HTMLElement): boolean {
  return text.getBoundingClientRect().bottom > 0;
}

/**
 * Moves the disc with the page where the browser has no scroll timelines in
 * CSS. Reads the same two custom properties the CSS animation uses.
 */
function useSwingWithoutScrollTimelines(disc: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = disc.current;
    if (!el) return;
    if (typeof CSS !== "undefined" && CSS.supports("animation-timeline: scroll()")) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    const place = () => {
      frame = 0;
      if (calm.matches) {
        el.style.removeProperty("rotate");
        return;
      }
      const style = getComputedStyle(el);
      const swing = Number.parseFloat(style.getPropertyValue("--ink-swing")) || 0;
      const range = Number.parseFloat(style.getPropertyValue("--ink-range")) || 1;
      const left = Math.max(0, 1 - window.scrollY / range);
      el.style.rotate = `${(swing * left).toFixed(3)}deg`;
    };
    const request = () => {
      if (!frame) frame = requestAnimationFrame(place);
    };
    place();
    window.addEventListener("scroll", request, { passive: true });
    window.addEventListener("resize", request);
    calm.addEventListener("change", request);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", request);
      window.removeEventListener("resize", request);
      calm.removeEventListener("change", request);
      el.style.removeProperty("rotate");
    };
  }, [disc]);
}

/**
 * Keeps the browser's own chrome (the phone status bar) in the colour of what
 * is under it: ink while the hero is at the top of the window in the paper
 * look, the page colour otherwise. The dark look needs nothing: its hero is
 * close to its page colour.
 */
function useChromeOverInk(text: RefObject<HTMLElement | null>) {
  const { resolvedTheme } = useTheme();
  useEffect(() => {
    const el = text.current;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (!el || !meta || resolvedTheme !== "light") return;
    let frame = 0;
    let last = "";
    const paint = () => {
      frame = 0;
      const next = inkUnderTop(el) ? INK : PAPER;
      if (next !== last) {
        last = next;
        meta.setAttribute("content", next);
      }
    };
    const request = () => {
      if (!frame) frame = requestAnimationFrame(paint);
    };
    paint();
    window.addEventListener("scroll", request, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", request);
      meta.setAttribute("content", PAPER);
    };
  }, [text, resolvedTheme]);
}

export interface HeroInkProps {
  /** The hero's text column: the disc hangs from just under its last line. */
  anchor: RefObject<HTMLElement | null>;
}

/** Render it as the first child of the hero's text column (which must be `relative`). */
export function HeroInk({ anchor }: HeroInkProps) {
  const disc = useRef<HTMLDivElement>(null);
  useSwingWithoutScrollTimelines(disc);
  useChromeOverInk(anchor);
  return <div ref={disc} aria-hidden data-slot="hero-ink" className="landing-ink" />;
}
