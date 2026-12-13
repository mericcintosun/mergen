import { useEffect } from "react";

export interface PageMetaProps {
  /** Without a title the document title is just "Mergen". Never put a phone number here. */
  title?: string;
  description?: string;
}

const DEFAULT_DESCRIPTION = "Pay a phone number from the Stellar wallet you already have.";

/** Sets document.title to "<title> · Mergen" and the meta description. Renders nothing. */
export function PageMeta({ title, description }: PageMetaProps) {
  useEffect(() => {
    document.title = title ? `${title} · Mergen` : "Mergen";
    let meta = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "description";
      document.head.appendChild(meta);
    }
    meta.content = description ?? DEFAULT_DESCRIPTION;
  }, [title, description]);
  return null;
}
