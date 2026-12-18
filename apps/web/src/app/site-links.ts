import { useLocation } from "react-router";
import { withoutLanguage } from "@/i18n/languages";

/** The pages in the header and the phone menu, by their English address. */
export const NAV = [
  { to: "/how-it-works", label: "howItWorks" },
  { to: "/privacy", label: "privacy" },
] as const;

/** The address of the page, whatever its language. */
export const usePage = () => withoutLanguage(useLocation().pathname);
