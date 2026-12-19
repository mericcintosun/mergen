/**
 * The site layout for /, /how-it-works, /privacy and the not-found page:
 * a skip link, the header bar, the page, and a calm footer.
 *
 * The header (components/brand/header-bar.tsx) holds the logo, the page
 * links, the language, the light and dark switch and the one call to action. At the top of
 * a page it is part of the paper; once the page scrolls it gathers into a
 * floating strip of card stock. A soft highlight slides between the page
 * links and rests on the current page. On phones the links and the languages
 * move into a sheet behind a menu button.
 *
 * One primary button per screen: while a page's own primary button is on
 * screen (the hero's "Try the demo", for example) the header's button is a
 * quiet outline. When that button scrolls away, the header's turns to ink.
 */
import {
  Suspense,
  ViewTransition,
  lazy,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
} from "react";
import { Outlet, useLocation } from "react-router";
import { BrandLink, HeaderBar } from "@/components/brand/header-bar";
import { LanguageSwitch } from "@/components/brand/language-switch";
import { LogoMark } from "@/components/brand/logo-mark";
import { ThemeToggle } from "@/components/brand/theme-toggle";
import { Container, LinkButton, OutsideLink, TextLink } from "@/components/site";
import { Button } from "@/components/ui/button";
import { useSite } from "@/i18n";
import { LocalLink, LocalNavLink } from "@/i18n/local-link";
import { cn } from "@/lib/utils";
import { NAV, usePage } from "./site-links";

const MAIN_ID = "main";

function SkipLink() {
  const site = useSite().shell;
  const skip = (e: MouseEvent<HTMLAnchorElement>) => {
    const main = document.getElementById(MAIN_ID);
    if (!main) return;
    e.preventDefault();
    main.focus({ preventScroll: true });
    main.scrollIntoView();
  };
  return (
    <a
      href={`#${MAIN_ID}`}
      onClick={skip}
      className="sr-only rounded-full bg-primary text-sm font-medium text-primary-foreground shadow-lift focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:px-4 focus:py-2.5"
    >
      {site.skipLink}
    </a>
  );
}

/** Pages with no primary button on their first screen: the header's starts as ink there. */
const NO_PRIMARY_AT_TOP = new Set(["/how-it-works", "/privacy"]);

/**
 * True while a primary button that belongs to the page is on screen, below
 * the header. The header's own button steps back while that is the case.
 */
function usePagePrimaryOnScreen(pathname: string) {
  const [state, setState] = useState({ pathname, onScreen: !NO_PRIMARY_AT_TOP.has(pathname) });
  // A new page starts from its own first-screen value, before the observer reports.
  const onScreen = state.pathname === pathname ? state.onScreen : !NO_PRIMARY_AT_TOP.has(pathname);

  useEffect(() => {
    const main = document.getElementById(MAIN_ID);
    if (!main || typeof IntersectionObserver === "undefined") return;
    const watched = new Set<Element>();
    const visible = new Set<Element>();
    let seen = false;
    const report = () => {
      // Until the page has shown a primary button, keep its first-screen value.
      if (seen) setState({ pathname, onScreen: visible.size > 0 });
    };
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.add(entry.target);
          else visible.delete(entry.target);
        }
        seen = true;
        report();
      },
      // Any part of it showing counts: the header capsule is narrow, so a button can
      // still be seen beside it until it has left the screen completely.
      { threshold: 0 },
    );
    const scan = () => {
      const found = new Set(main.querySelectorAll('[data-slot="button"][data-variant="default"]'));
      for (const el of found) {
        if (!watched.has(el)) {
          watched.add(el);
          io.observe(el);
        }
      }
      for (const el of watched) {
        if (!found.has(el)) {
          watched.delete(el);
          visible.delete(el);
          io.unobserve(el);
          report();
        }
      }
    };
    scan();
    // Pages are lazy: their buttons can arrive after this effect runs.
    let frame = 0;
    const mo = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(scan);
    });
    mo.observe(main, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(frame);
      mo.disconnect();
      io.disconnect();
    };
  }, [pathname]);

  return onScreen;
}

/** Two short lines, drawn to match the hairline weight of the logo arc. */
function MenuGlyph() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden className="size-5">
      <path
        d="M3.5 7.25h13M3.5 12.75h13"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * The page links. One soft highlight sits behind them: it rests on the
 * current page, slides to the link under the pointer (or the keyboard focus)
 * and goes back when the pointer leaves. When it appears from nothing it
 * fades in where it is needed instead of flying there.
 */
function SiteNav() {
  const site = useSite().shell;
  const pathname = usePage();
  const listRef = useRef<HTMLUListElement>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [box, setBox] = useState<{ left: number; width: number } | null>(null);
  const wasShown = useRef(false);
  const active = NAV.find((l) => l.to === pathname)?.to ?? null;
  const target = hovered ?? active;

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || !target) return;
    // Measure the list item, not the link: the link's own offset is counted from its item, so it is always 0.
    const item = list.querySelector<HTMLElement>(`[data-nav="${target}"]`)?.parentElement;
    if (!item) return;
    const measure = () => setBox({ left: item.offsetLeft, width: item.offsetWidth });
    measure();
    // The links get wider or narrower when the web font arrives.
    let alive = true;
    void document.fonts?.ready.then(() => {
      if (alive) measure();
    });
    return () => {
      alive = false;
    };
  }, [target]);

  const shown = target !== null && box !== null;
  // Read before the effect below runs: true while the highlight is fading in from nothing.
  const appearing = shown && !wasShown.current;
  useEffect(() => {
    wasShown.current = shown;
  }, [shown]);

  return (
    <nav aria-label={site.nav.label} onPointerLeave={() => setHovered(null)}>
      <ul ref={listRef} className="relative flex items-center">
        <li aria-hidden className="pointer-events-none absolute inset-y-0 left-0">
          <span
            className="block h-10 rounded-full bg-foreground/[0.06] transition-[transform,width,opacity] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none"
            style={{
              width: box?.width ?? 0,
              transform: `translateX(${box?.left ?? 0}px)`,
              opacity: shown ? 1 : 0,
              transitionProperty: appearing ? "opacity" : undefined,
            }}
          />
        </li>
        {NAV.map((l) => (
          <li key={l.to} className="relative">
            <LocalNavLink
              to={l.to}
              end
              data-nav={l.to}
              onPointerEnter={() => setHovered(l.to)}
              onFocus={() => setHovered(l.to)}
              onBlur={() => setHovered(null)}
              className="flex h-10 items-center rounded-full px-4 text-[15px] font-medium whitespace-nowrap text-muted-foreground transition-colors duration-200 hover:text-foreground aria-[current=page]:text-foreground"
            >
              {site.nav[l.label]}
            </LocalNavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

const loadPhoneMenu = () => import("./phone-menu");
const PhoneMenuSheet = lazy(loadPhoneMenu);
/** Only on a small screen, where the button is, and after everything else. */
const PHONE = "(max-width: 767px)";

/** The menu button of a phone. The sheet it opens is fetched when the page has settled. */
function PhoneMenu() {
  const site = useSite().shell;
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  /** Once it was opened it stays, so that it can close in its own time. */
  const [wanted, setWanted] = useState(false);
  useEffect(() => {
    if (!window.matchMedia(PHONE).matches) return;
    const idle = window.setTimeout(() => void loadPhoneMenu().catch(() => undefined), 1500);
    return () => window.clearTimeout(idle);
  }, []);
  return (
    <>
      <Button
        ref={button}
        variant="ghost"
        className="size-11 rounded-full text-foreground/80 hover:bg-foreground/[0.06] hover:text-foreground md:hidden"
        aria-label={site.menu.open}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          setWanted(true);
          setOpen(true);
        }}
      >
        <MenuGlyph />
      </Button>
      {wanted && (
        <Suspense fallback={null}>
          <PhoneMenuSheet open={open} onOpenChange={setOpen} opener={button} />
        </Suspense>
      )}
    </>
  );
}

function SiteHeader() {
  const site = useSite().shell;
  const pathname = usePage();
  const quiet = usePagePrimaryOnScreen(pathname);
  return (
    <HeaderBar
      brand={<BrandLink label={site.homeLabel} />}
      center={<SiteNav />}
      actions={
        <>
          <LanguageSwitch className="max-md:hidden" />
          <ThemeToggle />
          <LinkButton
            to="/app"
            size="default"
            variant={quiet ? "outline" : "default"}
            className={cn(
              "ml-1 hidden h-10 rounded-full px-[18px] text-[14px] md:inline-flex",
              quiet &&
                "border-input/50 bg-transparent hover:bg-foreground/[0.06] dark:border-input/60 dark:bg-transparent dark:hover:bg-foreground/[0.08]",
            )}
          >
            {site.nav.tryDemo}
          </LinkButton>
          <PhoneMenu />
        </>
      }
    />
  );
}

/** The account where the team posts news. */
const X_ACCOUNT = "https://x.com/GetMergen";

function SiteFooter() {
  const site = useSite().shell;
  return (
    <footer className="border-t border-border">
      <Container className="flex flex-col gap-8 py-10 md:flex-row md:items-center md:justify-between md:py-12">
        <div className="flex flex-col gap-2">
          <LocalLink
            to="/"
            aria-label={site.homeLabel}
            className="-mx-1 w-fit rounded-lg px-1 py-1"
          >
            <LogoMark size={28} withWordmark />
          </LocalLink>
          <p className="text-sm leading-5 text-muted-foreground">{site.footer.line}</p>
        </div>
        <nav aria-label={site.footer.label}>
          <ul className="flex flex-wrap items-center gap-x-7 gap-y-3 text-sm leading-5">
            <li>
              <TextLink to="/how-it-works">{site.nav.howItWorks}</TextLink>
            </li>
            <li>
              <TextLink to="/privacy">{site.nav.privacy}</TextLink>
            </li>
            <li>
              <TextLink to="/app">{site.nav.tryDemo}</TextLink>
            </li>
            <li>
              <OutsideLink href={X_ACCOUNT} className="before:hidden">
                {site.footer.x}
              </OutsideLink>
            </li>
          </ul>
        </nav>
      </Container>
    </footer>
  );
}

export default function SiteLayout() {
  const { pathname } = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const lastPath = useRef<string | null>(null);

  // After a navigation (not the first load), move focus to the new page so a
  // screen reader starts there. Scrolling is left to ScrollRestoration.
  useEffect(() => {
    if (lastPath.current !== null && lastPath.current !== pathname) {
      mainRef.current?.focus({ preventScroll: true });
    }
    lastPath.current = pathname;
  }, [pathname]);

  return (
    <div className="flex min-h-dvh flex-col">
      <SkipLink />
      <SiteHeader />
      <ViewTransition key={pathname} enter="page-enter" exit="page-exit" default="none">
        <main
          id={MAIN_ID}
          ref={mainRef}
          tabIndex={-1}
          className="flex flex-1 flex-col outline-none"
        >
          <Outlet />
        </main>
      </ViewTransition>
      <SiteFooter />
    </div>
  );
}
