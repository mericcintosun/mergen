import { useState, type ReactNode } from "react";
import { Accordion as AccordionPrimitive } from "radix-ui";
import { m, useReducedMotion } from "motion/react";
import { Accordion, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { enter, exit, morph } from "@/lib/motion";

export interface FaqItem {
  q: string;
  a: ReactNode;
}

export interface FaqProps {
  items: readonly FaqItem[];
  className?: string;
}

/**
 * Questions and answers on the shadcn accordion. One answer is open at a time:
 * opening a question closes the one before it, and a second tap closes it. An
 * answer opens with a height spring and fades in; closing is quicker. Under
 * reduced motion it is instant.
 * Closed answers are inert, so neither the keyboard nor a screen reader lands
 * in them.
 */
export function Faq({ items, className }: FaqProps) {
  const [open, setOpen] = useState("");
  const reduce = useReducedMotion();

  return (
    <Accordion
      type="single"
      collapsible
      value={open}
      onValueChange={setOpen}
      className={className ?? "border-y border-border"}
    >
      {items.map((item, i) => {
        const value = `q${i}`;
        const isOpen = open === value;
        return (
          <AccordionItem key={value} value={value} className="border-border">
            <AccordionTrigger className="cursor-pointer gap-6 rounded-none py-5 text-base leading-6 font-medium hover:no-underline focus-visible:ring-0 **:data-[slot=accordion-trigger-icon]:mt-1 **:data-[slot=accordion-trigger-icon]:size-4">
              {item.q}
            </AccordionTrigger>
            <AccordionPrimitive.Content forceMount asChild>
              <m.div
                initial={false}
                animate={{
                  height: isOpen ? "auto" : 0,
                  opacity: isOpen ? 1 : 0,
                }}
                transition={
                  reduce
                    ? { duration: 0 }
                    : isOpen
                      ? { height: morph, opacity: enter }
                      : { height: { ...morph, bounce: 0 }, opacity: exit }
                }
                inert={!isOpen}
                className="overflow-hidden"
              >
                <div className="max-w-[56ch] pb-5 text-base leading-[26px] text-pretty text-muted-foreground">
                  {item.a}
                </div>
              </m.div>
            </AccordionPrimitive.Content>
          </AccordionItem>
        );
      })}
    </Accordion>
  );
}
