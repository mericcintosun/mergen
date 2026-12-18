/**
 * Links between the pages keep the language: "/privacy" leads to "/tr/privacy" on a Turkish
 * page. Every internal link goes through here, directly or through LinkButton and TextLink.
 */
import type { ComponentProps } from "react";
import { Link, NavLink, type To } from "react-router";
import { useLanguage } from "./index";
import { localPath, type Language } from "./languages";

/** The address of a page in `language`. Only the path changes, never a query or a fragment. */
export function localTo(to: To, language: Language): To {
  if (typeof to !== "string") {
    return to.pathname ? { ...to, pathname: localPath(to.pathname, language) } : to;
  }
  if (!to.startsWith("/")) return to;
  const cut = to.search(/[?#]/);
  return cut < 0
    ? localPath(to, language)
    : `${localPath(to.slice(0, cut), language)}${to.slice(cut)}`;
}

export function LocalLink({ to, ...rest }: ComponentProps<typeof Link>) {
  return <Link to={localTo(to, useLanguage())} {...rest} />;
}

export function LocalNavLink({ to, ...rest }: ComponentProps<typeof NavLink>) {
  return <NavLink to={localTo(to, useLanguage())} {...rest} />;
}
