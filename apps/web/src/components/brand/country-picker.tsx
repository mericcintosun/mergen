import { useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import type { CountryCode } from "libphonenumber-js";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Drawer, DrawerContent, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";
import {
  countries,
  countryOf,
  searchCountries,
  suggestedCountries,
  type Country,
} from "@/state/phone";
import { Flag } from "./flag";

export interface CountryPickerLabels {
  /** The picker's name: read by a screen reader, shown as the heading of the sheet. */
  title: string;
  /** Placeholder and name of the search field. */
  search: string;
  /** Shown when a search finds nothing. */
  empty: string;
  /** Heading of the short list on top. */
  suggested: string;
  /** Heading of the full list. */
  all: string;
  /** Read after the name of the country that is picked now. */
  current: string;
}

export interface CountryPickerProps {
  value: CountryCode;
  onChange: (c: CountryCode) => void;
  labels: CountryPickerLabels;
  /** The element that opens the picker (rendered asChild). */
  trigger: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

/** The device languages, most wanted first. */
function deviceLanguages(): readonly string[] {
  if (typeof navigator === "undefined") return [];
  return navigator.languages.length > 0 ? navigator.languages : [navigator.language];
}

function Row({
  country,
  group,
  current,
  currentLabel,
  onPick,
}: {
  country: Country;
  /** Keeps the value unique when a country is in two groups. */
  group: string;
  current: boolean;
  currentLabel: string;
  onPick: (code: CountryCode) => void;
}) {
  return (
    <CommandItem
      value={`${group}:${country.code}`}
      data-checked={current}
      onSelect={() => onPick(country.code)}
      className="min-h-11 gap-3 rounded-lg px-3 text-[15px] leading-5"
    >
      <Flag country={country.code} />
      {/* The name gives way, the calling code never does. */}
      <span className="min-w-0 flex-1 truncate">{country.name}</span>
      <span className="shrink-0 font-mono text-[13px] leading-5 text-muted-foreground nums">
        {country.calling}
      </span>
      {current && <span className="sr-only">{currentLabel}</span>}
    </CommandItem>
  );
}

/**
 * The search field and the list. With nothing typed: a short "Suggested" group
 * (the device country, the United Kingdom, the current one), then every country
 * A to Z. With a search: the matches, best first.
 */
function CountryList({
  value,
  onPick,
  labels,
  roomy,
  inputRef,
}: {
  value: CountryCode;
  onPick: (code: CountryCode) => void;
  labels: CountryPickerLabels;
  /** The sheet on a phone: a taller search field, 16 px type, a list that fills the sheet. */
  roomy: boolean;
  inputRef?: Ref<HTMLInputElement>;
}) {
  const [query, setQuery] = useState("");
  const found = useMemo(() => searchCountries(query), [query]);
  const suggested = useMemo(
    () => suggestedCountries(deviceLanguages(), value).map(countryOf),
    [value],
  );
  const row = (group: string) => (country: Country) => (
    <Row
      key={country.code}
      country={country}
      group={group}
      current={country.code === value}
      currentLabel={labels.current}
      onPick={onPick}
    />
  );

  return (
    <Command
      shouldFilter={false}
      // Arrow keys start from the country that is picked now (it is always suggested).
      defaultValue={`suggested:${value}`}
      label={labels.search}
      className={cn(
        "min-h-0 rounded-none! bg-transparent p-1.5",
        roomy ? "flex-1 **:data-[slot=input-group]:h-11!" : "**:data-[slot=input-group]:h-10!",
      )}
    >
      <CommandInput
        ref={inputRef}
        value={query}
        onValueChange={setQuery}
        placeholder={labels.search}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="search"
        className={cn("h-full", roomy && "text-base")}
      />
      <CommandList
        label={labels.all}
        className={cn(
          "mt-1.5 scroll-py-2",
          roomy
            ? "max-h-none flex-1 pb-[env(safe-area-inset-bottom)]"
            : "max-h-[min(21rem,calc(var(--radix-popover-content-available-height)-5rem))]",
        )}
      >
        <CommandEmpty className="py-10 text-center text-[15px] text-muted-foreground">
          {labels.empty}
        </CommandEmpty>
        {found === null ? (
          <>
            <CommandGroup heading={labels.suggested}>
              {suggested.map(row("suggested"))}
            </CommandGroup>
            <CommandGroup heading={labels.all}>{countries().map(row("all"))}</CommandGroup>
          </>
        ) : (
          found.length > 0 && <CommandGroup>{found.map(row("found"))}</CommandGroup>
        )}
      </CommandList>
    </Command>
  );
}

/**
 * Country picker for the phone field: a flag, the name and the calling code per
 * row, with a search that knows other names ("UK", "Holland") and calling codes
 * ("+90"). A popover at 768 px and wider, a bottom sheet below. Arrow keys,
 * Enter and Escape work; focus goes back to the trigger when it closes.
 */
export function CountryPicker({
  value,
  onChange,
  labels,
  trigger,
  open: openProp,
  onOpenChange,
}: CountryPickerProps) {
  const [openState, setOpenState] = useState(false);
  const open = openProp ?? openState;
  const setOpen = (o: boolean) => {
    setOpenState(o);
    onOpenChange?.(o);
  };
  const wide = useMediaQuery("(min-width: 768px)");
  const searchRef = useRef<HTMLInputElement>(null);

  const pick = (code: CountryCode) => {
    setOpen(false);
    if (code !== value) onChange(code);
  };

  if (wide) {
    return (
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>{trigger}</PopoverTrigger>
        <PopoverContent
          align="start"
          sideOffset={8}
          aria-label={labels.title}
          className="w-[min(22.5rem,calc(100vw-2.5rem))] gap-0 rounded-2xl p-0 shadow-lift"
        >
          <CountryList value={value} onPick={pick} labels={labels} roomy={false} />
        </PopoverContent>
      </Popover>
    );
  }

  return (
    <Drawer open={open} onOpenChange={setOpen}>
      <DrawerTrigger asChild>{trigger}</DrawerTrigger>
      <DrawerContent
        aria-describedby={undefined}
        onOpenAutoFocus={(event) => {
          // With a real keyboard, start in the search. On a touch screen the sheet
          // itself takes focus, so the on-screen keyboard stays down until the
          // search is tapped and the suggested countries stay in view.
          event.preventDefault();
          const keyboard = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
          const target = keyboard ? searchRef.current : (event.currentTarget as HTMLElement | null);
          target?.focus({ preventScroll: true });
        }}
        // Tall, so the list keeps a few rows above the on-screen keyboard.
        className="h-[88dvh] max-h-[88dvh]! rounded-t-[28px]! border-t-0! bg-popover shadow-sheet outline-none"
      >
        <DrawerTitle className="px-5 pt-4 pb-1 text-[17px] leading-6 font-semibold">
          {labels.title}
        </DrawerTitle>
        <CountryList value={value} onPick={pick} labels={labels} roomy inputRef={searchRef} />
      </DrawerContent>
    </Drawer>
  );
}
