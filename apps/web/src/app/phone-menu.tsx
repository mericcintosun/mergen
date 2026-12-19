/**
 * The menu of a phone: the pages of the site in a sheet that drops from the top, one link after
 * another, under the same row as the header, and the languages by name at its foot. It is fetched
 * on its own (see site-layout.tsx), so a large screen never loads it.
 */
import type { RefObject } from "react";
import { m } from "motion/react";
import { BrandLink } from "@/components/brand/header-bar";
import { LanguageList } from "@/components/brand/language-switch";
import { ThemeToggle } from "@/components/brand/theme-toggle";
import { LinkButton } from "@/components/site";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useSite } from "@/i18n";
import { LocalLink } from "@/i18n/local-link";
import { enter } from "@/lib/motion";
import { NAV, usePage } from "./site-links";

/** The close glyph: the two lines of the menu button, crossed. */
function CloseGlyph() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden className="size-5">
      <path
        d="M5.25 5.25l9.5 9.5M14.75 5.25l-9.5 9.5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

export interface PhoneMenuSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The button that opened it, which gets the keyboard focus back. */
  opener: RefObject<HTMLButtonElement | null>;
}

export default function PhoneMenuSheet({ open, onOpenChange, opener }: PhoneMenuSheetProps) {
  const site = useSite().shell;
  const pathname = usePage();
  const close = () => onOpenChange(false);
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="top"
        showCloseButton={false}
        className="gap-0 rounded-b-[28px] border-border bg-card pb-[max(20px,env(safe-area-inset-bottom))] shadow-sheet outline-none"
        // Focus the sheet itself, not its first button: that one would look as if it was pressed.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          opener.current?.focus({ preventScroll: true });
        }}
      >
        {/* The same row as the header: the logo, the look switch, and close where the menu button was. */}
        <SheetHeader className="h-[72px] flex-row items-center justify-between gap-0 px-5 py-0">
          <SheetTitle className="sr-only">{site.menu.title}</SheetTitle>
          <SheetDescription className="sr-only">{site.menu.description}</SheetDescription>
          <BrandLink label={site.homeLabel} onClick={close} />
          <div className="flex items-center gap-1.5">
            <ThemeToggle />
            <SheetClose asChild>
              <Button
                variant="ghost"
                className="size-11 rounded-full text-foreground/80 hover:bg-foreground/[0.06] hover:text-foreground"
                aria-label={site.menu.close}
              >
                <CloseGlyph />
              </Button>
            </SheetClose>
          </div>
        </SheetHeader>
        <nav aria-label={site.nav.label} className="px-5 pt-1">
          <ul className="flex flex-col">
            {NAV.map((l, i) => (
              <m.li
                key={l.to}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0, transition: { ...enter, delay: 0.06 + i * 0.05 } }}
                className="border-b border-border last:border-b-0"
              >
                <LocalLink
                  to={l.to}
                  onClick={close}
                  aria-current={pathname === l.to ? "page" : undefined}
                  className="flex h-14 items-center text-[22px] leading-7 font-semibold tracking-[-0.01em] text-foreground/70 aria-[current=page]:text-foreground"
                >
                  {site.nav[l.label]}
                </LocalLink>
              </m.li>
            ))}
          </ul>
        </nav>
        <m.div
          initial={{ opacity: 0, y: 10 }}
          animate={{
            opacity: 1,
            y: 0,
            transition: { ...enter, delay: 0.06 + NAV.length * 0.05 },
          }}
          className="px-5 pt-6"
        >
          <LinkButton to="/app" onClick={close} className="w-full">
            {site.nav.tryDemo}
          </LinkButton>
        </m.div>
        {/* A phone has room for the names, so the choice is written out: one press, no list. */}
        <m.div
          initial={{ opacity: 0, y: 10 }}
          animate={{
            opacity: 1,
            y: 0,
            transition: { ...enter, delay: 0.06 + (NAV.length + 1) * 0.05 },
          }}
          className="px-4 pt-4"
        >
          <LanguageList />
        </m.div>
      </SheetContent>
    </Sheet>
  );
}
