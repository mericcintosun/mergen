/**
 * The shape every language has to have: the English words decide it, and any text may stand
 * in their place. A missing or a surplus entry in another language is a type error.
 */
import type * as en from "./en";

/** Entries the code goes by, not words for a reader. They are the same in every language. */
type Fixed = "id" | "code" | "dial" | "src";

type Words<T> = T extends string
  ? string
  : T extends number | boolean
    ? T
    : { readonly [K in keyof T]: K extends Fixed ? T[K] : Words<T[K]> };

export type Dictionary = Words<typeof en>;
/** The words of the app, read with t("…"). */
export type AppWords = Dictionary["app"];
/** The words of the site pages, read with useSite(). */
export type SiteWords = Dictionary["site"];
