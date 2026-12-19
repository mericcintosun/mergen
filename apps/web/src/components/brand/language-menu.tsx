/**
 * The list behind the language switch (./language-switch.tsx): every language by its own name,
 * the current one marked. It is a file of its own so that a page of the site fetches the menu's
 * code only when somebody is about to use it.
 */
import type { ReactElement } from "react";
import { LANGUAGES, LANGUAGE_NAMES, isLanguage, type Language } from "@/i18n/languages";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export interface LanguageMenuProps {
  /** The language the page is in. */
  language: Language;
  onChange: (language: Language) => void;
  /** The button of the switch. */
  children: ReactElement;
  /** Open as soon as it is there: the press that fetched it asked for it. */
  defaultOpen?: boolean;
}

export default function LanguageMenu({
  language,
  onChange,
  children,
  defaultOpen,
}: LanguageMenuProps) {
  return (
    // Not modal, like the app's own menu: a press outside closes it and still reaches what was
    // pressed.
    <DropdownMenu modal={false} defaultOpen={defaultOpen}>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={10}
        className="w-44 rounded-2xl p-1.5 shadow-lift"
      >
        <DropdownMenuRadioGroup
          value={language}
          onValueChange={(value) => {
            if (isLanguage(value)) onChange(value);
          }}
        >
          {LANGUAGES.map((each) => (
            <DropdownMenuRadioItem
              key={each}
              value={each}
              // Each name is in its own language, and is read out that way.
              lang={each}
              className="min-h-11 rounded-lg pl-2.5 text-[15px]"
            >
              {LANGUAGE_NAMES[each]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
