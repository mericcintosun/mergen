import { useEffect, useRef } from "react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";

export interface CommandMenuProps {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  placeholder: string;
  empty: string;
  groups: {
    heading: string;
    items: { id: string; label: string; shortcut?: string; onSelect: () => void }[];
  }[];
  /** Screen-reader title of the dialog; defaults to the placeholder. */
  title?: string;
}

/** Opens and closes the menu on Cmd+K (macOS) or Ctrl+K. */
export function useCommandMenuShortcut(open: boolean, onOpenChange: (o: boolean) => void) {
  const ref = useRef({ open, onOpenChange });
  useEffect(() => {
    ref.current = { open, onOpenChange };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        ref.current.onOpenChange(!ref.current.open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

/**
 * A rule between two groups that are both showing. Drawn on the group itself:
 * a separator element is not allowed inside the list, and a rule must not
 * stay behind when typing hides the group above it.
 */
const groupRule =
  "[[cmdk-group]:not([hidden])~&]:mt-1 [[cmdk-group]:not([hidden])~&]:border-t [[cmdk-group]:not([hidden])~&]:border-border [[cmdk-group]:not([hidden])~&]:pt-1";

/**
 * Keyboard-first command menu (cmdk in a shadcn Dialog). It opens instantly:
 * no animation on a keyboard-triggered surface. It has no button of its own,
 * so on close it hands focus back to whatever had it when the menu opened.
 */
export function CommandMenu({
  open,
  onOpenChange,
  placeholder,
  empty,
  groups,
  title,
}: CommandMenuProps) {
  useCommandMenuShortcut(open, onOpenChange);
  const cameFrom = useRef<HTMLElement | null>(null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="top-[18vh] translate-y-0 gap-0 overflow-hidden rounded-2xl! bg-popover p-0 shadow-lift ring-1 ring-foreground/5 duration-0 data-open:animate-none data-closed:animate-none sm:max-w-[520px]"
        onOpenAutoFocus={() => {
          const el = document.activeElement;
          cameFrom.current = el instanceof HTMLElement && el !== document.body ? el : null;
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          // A command may have opened something of its own (the unlink confirm): leave focus there.
          if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
          const el = cameFrom.current;
          if (el?.isConnected) el.focus();
        }}
      >
        <DialogHeader className="sr-only">
          <DialogTitle>{title ?? placeholder}</DialogTitle>
          <DialogDescription>{placeholder}</DialogDescription>
        </DialogHeader>
        <Command className="rounded-2xl! bg-transparent">
          <CommandInput placeholder={placeholder} className="h-10 text-[15px]" />
          <CommandList className="max-h-[min(360px,50vh)] p-1">
            <CommandEmpty className="py-8 text-sm text-muted-foreground">{empty}</CommandEmpty>
            {groups.map((group) => (
              <CommandGroup key={group.heading} heading={group.heading} className={groupRule}>
                {group.items.map((item) => (
                  <CommandItem
                    key={item.id}
                    value={`${item.label} ${item.id}`}
                    onSelect={() => {
                      onOpenChange(false);
                      item.onSelect();
                    }}
                    className="min-h-11 rounded-lg! px-3 text-[15px]"
                  >
                    {item.label}
                    {item.shortcut && (
                      <CommandShortcut className="tracking-normal">
                        <Kbd className="font-mono">{item.shortcut}</Kbd>
                      </CommandShortcut>
                    )}
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
