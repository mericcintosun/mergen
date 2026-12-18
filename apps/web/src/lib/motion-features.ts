/**
 * motion's full feature set (animations, gestures, drag and layout), a file of its own beside
 * the entry chunk. main.tsx loads it before it draws the page: without it, `m` components stay
 * in their initial state.
 */
export { domMax as default } from "motion/react";
