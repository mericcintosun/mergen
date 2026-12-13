/**
 * motion's full feature set (animations, gestures, drag and layout), loaded
 * after first paint by <LazyMotion> in main.tsx so it stays out of the entry
 * chunk. Until it arrives, `m` components render in their initial state.
 */
export { domMax as default } from "motion/react";
