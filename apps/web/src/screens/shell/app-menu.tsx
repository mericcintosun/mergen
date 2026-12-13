/**
 * The one overflow menu in the app header: How it works, Privacy, About this
 * demo and Start over. The light and dark switch sits next to it in the
 * header; there is one language.
 *
 * "About this demo" is where the app says, in plain words, what is not real
 * yet: the money is test money and the number link is kept by the demo
 * service, not saved on Stellar.
 */
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { BookOpen, Ellipsis, Info, RotateCcw, ShieldCheck } from "lucide-react";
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
import { linkStore } from "@/lib/link-store";

export interface AppMenuProps {
  onStartOver: () => void;
  /** False while something is in flight (a claim, a payment, an unlink). */
  canStartOver: boolean;
}

const itemClass = "min-h-11 rounded-lg px-2.5 text-[15px]";

export function AppMenu({ onStartOver, canStartOver }: AppMenuProps) {
  const { t } = useTranslation();
  const [aboutOpen, setAboutOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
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
            <Link to="/how-it-works">
              <BookOpen /> {t("shell.menu.howItWorks")}
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild className={itemClass}>
            <Link to="/privacy">
              <ShieldCheck /> {t("shell.menu.privacy")}
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem className={itemClass} onSelect={() => setAboutOpen(true)}>
            <Info /> {t("shell.menu.about")}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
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
            <DialogDescription className="text-[15px] leading-[22px] text-pretty text-muted-foreground">
              {t(linkStore === "stellar" ? "shell.about.body" : "shell.about.bodyLocal")}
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
