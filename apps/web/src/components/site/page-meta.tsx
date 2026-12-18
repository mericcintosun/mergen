import { useEffect } from "react";

export interface PageMetaProps {
  /** Shown as "<title> · Mergen" in the tab. Never put a phone number here. */
  title: string;
}

/**
 * Names the tab after an error screen. Every real page gets its title and description from
 * src/lib/seo.ts (written into its HTML by the build, kept in step by src/app/router.tsx); an
 * error screen can take the place of any of them, so it names itself. Renders nothing.
 */
export function PageMeta({ title }: PageMetaProps) {
  useEffect(() => {
    document.title = `${title} · Mergen`;
  }, [title]);
  return null;
}
