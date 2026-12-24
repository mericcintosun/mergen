/**
 * The one overflow menu in the app header: How it works, Privacy, About this demo, the guide
 * and Start over. The language and the light and dark switch sit next to it in the header.
 *
 * "About this demo" is where the app says, in plain words, that this is a test network with
 * test money, how long a link lasts, and that the check of real numbers is not finished.
 *
 * The two pages of the site open in a tab of their own. The list of what happened and a quick
 * test wallet are in the memory of this page: whoever left it to read something would lose both.
 */
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowUpRight,
  BookOpen,
  Ellipsis,
  Info,
  ListChecks,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { LocalLink } from "@/i18n/local-link";
import { claimOf, type Mine } from "@/state/machine";
import { useMergen } from "@/state/store";

export interface AppMenuProps {
  onStartOver: () => void;
  /** False while something is in flight (a claim, a payment, an unlink). */
  canStartOver: boolean;
}

/** A made-up number is linked for as many days (DEMO_TTL_HOURS of the number service). */
const MADE_UP_DAYS = 7;
const DAY_MS = 86_400_000;

/**
 * How long the link of the person's number lasts, in days. It is read from the link itself: one's
 * own number is linked for a month or for a day, and a change of wallets leaves the end as it was.
 */
function linkDays(mine: Mine): number {
  const link = claimOf(mine)?.record;
  if (!link) return MADE_UP_DAYS;
  return Math.max(
    1,
    Math.round((Date.parse(link.expiresAt) - Date.parse(link.claimedAt)) / DAY_MS),
  );
}

const itemClass = "min-h-11 rounded-lg px-2.5 text-[15px]";

export function AppMenu({ onStartOver, canStartOver }: AppMenuProps) {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const [aboutOpen, setAboutOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const days = linkDays(state.mine);
  return (
    <>
      {/* Not modal: a press outside the menu closes it and still reaches what was pressed.
          A modal menu took that press for itself, so a tab needed a second one. */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            ref={menuButton}
            variant="ghost"
            aria-label={t("shell.menu.label")}
            className="size-11 rounded-full text-foreground/80 hover:bg-foreground/[0.06] hover:text-foreground aria-expanded:bg-foreground/[0.06]"
          >
            <Ellipsis className="size-5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          sideOffset={10}
          className="w-56 rounded-2xl p-1.5 shadow-lift"
        >
          <DropdownMenuItem asChild className={itemClass}>
            <LocalLink to="/how-it-works" target="_blank" rel="noopener">
              <BookOpen /> {t("shell.menu.howItWorks")}
              <ArrowUpRight className="ml-auto size-3.5" />
            </LocalLink>
          </DropdownMenuItem>
          <DropdownMenuItem asChild className={itemClass}>
            <LocalLink to="/privacy" target="_blank" rel="noopener">
              <ShieldCheck /> {t("shell.menu.privacy")}
              <ArrowUpRight className="ml-auto size-3.5" />
            </LocalLink>
          </DropdownMenuItem>
          <DropdownMenuItem className={itemClass} onSelect={() => setAboutOpen(true)}>
            <Info /> {t("shell.menu.about")}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {state.guide.hidden && (
            <DropdownMenuItem className={itemClass} onSelect={actions.showGuide}>
              <ListChecks /> {t("shell.menu.guide")}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem className={itemClass} disabled={!canStartOver} onSelect={onStartOver}>
            <RotateCcw /> {t("shell.menu.startOver")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={aboutOpen} onOpenChange={setAboutOpen}>
        <DialogContent
          showCloseButton={false}
          className="gap-5 rounded-[24px] bg-popover p-6 shadow-lift sm:max-w-[380px]"
          // The menu item that opened this is gone by now, so hand focus back to the menu button.
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            menuButton.current?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle className="text-lg leading-[26px] font-semibold">
              {t("shell.about.title")}
            </DialogTitle>
            <DialogDescription
              asChild
              className="flex flex-col gap-2 text-[15px] leading-[22px] text-pretty text-muted-foreground"
            >
              <div>
                <p>{t(days === 1 ? "shell.about.bodyDay" : "shell.about.body", { days })}</p>
                {state.telegram && <p>{t("shell.about.real")}</p>}
              </div>
            </DialogDescription>
          </DialogHeader>
          <DialogClose asChild>
            <Button className="h-11 w-full rounded-xl text-[15px] font-semibold">
              {t("shell.about.close")}
            </Button>
          </DialogClose>
        </DialogContent>
      </Dialog>
    </>
  );
}
