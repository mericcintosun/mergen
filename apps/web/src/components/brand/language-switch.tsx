import { Suspense, lazy, useEffect, useState, type ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router";
import { Check } from "lucide-react";
import { changeLanguage, useLanguage } from "@/i18n";
import { LANGUAGES, LANGUAGE_NAMES, localPath, type Language } from "@/i18n/languages";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { LanguageMenuProps } from "./language-menu";

const loadMenu = () => import("./language-menu");
/**
 * Without the list (offline, blocked) the button stays and opens nothing: the words of another
 * language could not be fetched either.
 */
const LanguageMenu = lazy(() =>
  loadMenu().catch(() => ({ default: ({ children }: LanguageMenuProps) => children })),
);

/**
 * Changes the language. On a page of the site the address changes with it; in the app only the
 * words do. The choice is remembered on this device.
 */
function useChangeLanguage() {
  const navigate = useNavigate();
  const { pathname, search, hash } = useLocation();
  return async (next: Language) => {
    await changeLanguage(next);
    const to = localPath(pathname, next);
    if (to !== pathname) {
      await navigate(`${to}${search}${hash}`, { replace: true, preventScrollReset: true });
    }
  };
}

/** The round button of the switch: the two letters of the language the page is in. */
function SwitchButton({ className, ...rest }: ComponentProps<typeof Button>) {
  const { t } = useTranslation();
  const language = useLanguage();
  return (
    <Button
      type="button"
      variant="ghost"
      // The letters on the button belong to its name: somebody who speaks to their device says them.
      aria-label={`${language.toUpperCase()} · ${t("shell.language")}: ${LANGUAGE_NAMES[language]}`}
      data-hint={t("shell.language")}
      {...rest}
      className={cn(
        "size-11 rounded-full text-[13px] font-semibold tracking-[0.02em] text-foreground/80 hover:bg-foreground/[0.06] hover:text-foreground aria-expanded:bg-foreground/[0.06]",
        className,
      )}
    >
      {language.toUpperCase()}
    </Button>
  );
}

/**
 * The language switch, in every header: one round button with the letters of the language the
 * page is in. It opens a short list of every language by its own name, with the current one
 * marked. With two languages the button changed to the other one; with three, nobody could tell
 * where a press would lead.
 *
 * The list is fetched on its own (./language-menu.tsx), when the page has settled or at the first
 * sign that somebody wants it, so a page of the site does not wait for it. The button looks the
 * same before and after, and a press that comes first opens the list as soon as it is there.
 */
export function LanguageSwitch({ className }: { className?: string }) {
  const language = useLanguage();
  const change = useChangeLanguage();
  /** Whether the list has been asked for, and whether that was by a press. */
  const [asked, setAsked] = useState<"no" | "pressed">("no");

  useEffect(() => {
    const idle = window.setTimeout(() => void loadMenu().catch(() => undefined), 1500);
    return () => window.clearTimeout(idle);
  }, []);

  const warm = () => void loadMenu().catch(() => undefined);
  if (asked === "no") {
    return (
      <SwitchButton
        aria-haspopup="menu"
        aria-expanded={false}
        onPointerEnter={warm}
        onFocus={warm}
        onClick={() => setAsked("pressed")}
        className={className}
      />
    );
  }
  return (
    <Suspense fallback={<SwitchButton aria-haspopup="menu" aria-expanded className={className} />}>
      <LanguageMenu language={language} onChange={(next) => void change(next)} defaultOpen>
        <SwitchButton className={className} />
      </LanguageMenu>
    </Suspense>
  );
}

/**
 * The same choice written out, for the menu sheet of a phone, where there is room for the names:
 * one press, and no list inside a sheet.
 */
export function LanguageList({ className }: { className?: string }) {
  const { t } = useTranslation();
  const language = useLanguage();
  const change = useChangeLanguage();
  return (
    <div
      role="group"
      aria-label={t("shell.language")}
      className={cn("flex items-center gap-1", className)}
    >
      {LANGUAGES.map((each) => (
        <Button
          key={each}
          type="button"
          variant="ghost"
          lang={each}
          aria-pressed={each === language}
          onClick={() => void change(each)}
          className="h-11 flex-1 gap-1.5 rounded-full px-2 text-[15px] font-medium text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground aria-pressed:bg-foreground/[0.06] aria-pressed:text-foreground"
        >
          {each === language && <Check aria-hidden className="size-4" />}
          {LANGUAGE_NAMES[each]}
        </Button>
      ))}
    </div>
  );
}
