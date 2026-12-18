import { useLocation, useNavigate } from "react-router";
import { changeLanguage, useLanguage } from "@/i18n";
import { LANGUAGES, LANGUAGE_NAMES, localPath } from "@/i18n/languages";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * The language switch, in every header. With two languages one button is enough: it shows the
 * other one by its short name and says it in full, in that language. On a page of the site the
 * address changes with it; in the app only the words do. The choice is remembered on this
 * device.
 */
export function LanguageSwitch({ className }: { className?: string }) {
  const language = useLanguage();
  const navigate = useNavigate();
  const { pathname, search, hash } = useLocation();
  const next = LANGUAGES[(LANGUAGES.indexOf(language) + 1) % LANGUAGES.length]!;

  const change = async () => {
    await changeLanguage(next);
    const to = localPath(pathname, next);
    if (to !== pathname) {
      await navigate(`${to}${search}${hash}`, { replace: true, preventScrollReset: true });
    }
  };

  return (
    <Button
      type="button"
      variant="ghost"
      lang={next}
      // The letters on the button belong to its name: somebody who speaks to their device says them.
      aria-label={`${next.toUpperCase()} · ${LANGUAGE_NAMES[next]}`}
      data-hint={LANGUAGE_NAMES[next]}
      onClick={() => void change()}
      className={cn(
        "size-11 rounded-full text-[13px] font-semibold tracking-[0.02em] text-foreground/80 hover:bg-foreground/[0.06] hover:text-foreground",
        className,
      )}
    >
      {next.toUpperCase()}
    </Button>
  );
}
