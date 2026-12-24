import { useCallback, useSyncExternalStore } from "react";

/** Live result of a CSS media query. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const mql = window.matchMedia(query);
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** Dialog at 640 px and wider, Drawer below. */
export function useIsDesktop(): boolean {
  return useMediaQuery("(min-width: 640px)");
}

/** Two columns at 1024 px and wider: `lg:` in the class names. */
export function useIsWide(): boolean {
  return useMediaQuery("(min-width: 1024px)");
}
