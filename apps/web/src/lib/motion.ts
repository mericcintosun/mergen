/**
 * Motion presets. Every animation in the app picks one of these, so timing
 * stays consistent. Springs use visualDuration + bounce (Motion), tweens use an
 * ease-out curve. Only user-caused or state changes animate; nothing loops
 * except the small in-flight spinner.
 */
import type { Transition } from "motion/react";

/** Keys, buttons, chips. */
export const press = { type: "spring", visualDuration: 0.15, bounce: 0 } satisfies Transition;

/** Segmented highlight (layoutId), chip morphs. */
export const snap = { type: "spring", visualDuration: 0.28, bounce: 0.15 } satisfies Transition;

/** Sheets, pills, the button that becomes a status, the receipt. */
export const morph = { type: "spring", visualDuration: 0.4, bounce: 0.12 } satisfies Transition;

/** A result card landing. */
export const settle = { type: "spring", visualDuration: 0.5, bounce: 0.08 } satisfies Transition;

/** Ease-out used by every opacity/colour tween. Never ease-in on enter. */
export const easeOut = [0.23, 1, 0.32, 1] as const;

/** Enter tween: 180 ms ease-out. */
export const enter = { type: "tween", duration: 0.18, ease: easeOut } satisfies Transition;

/** Exit tween: 120 ms ease-out (exits are faster than enters). */
export const exit = { type: "tween", duration: 0.12, ease: easeOut } satisfies Transition;

/** Path ease for the "number to wallet" arc. */
export const pathEase = [0.32, 0.72, 0, 1] as const;

/** Text swap used with AnimatePresence mode="popLayout". */
export const textSwap = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0, transition: enter },
  exit: { opacity: 0, y: -8, transition: exit },
} as const;

/** List entry: layout plus a 6px fade-up. */
export const listEntry = {
  initial: { opacity: 0, y: 6 },
  animate: { opacity: 1, y: 0, transition: enter },
  exit: { opacity: 0, transition: exit },
} as const;
