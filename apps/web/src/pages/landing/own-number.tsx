/**
 * "Use your own number." Who says that a number is somebody's, who checks that, and who gets to
 * see the number on the way: one line for each, in the order in which it happens.
 *
 * Clay is a phone number here as everywhere: a filled dot stands where the number is, and an
 * empty ring where it never comes. The note says what is left to trust, and that this is a trial.
 */
import { useRef } from "react";
import { m, useInView, useReducedMotion } from "motion/react";
import { NumberChip } from "@/components/brand";
import { Container, Section, SectionHeading } from "@/components/site";
import { useSite } from "@/i18n";
import { DEMO_NUMBER } from "@/lib/demo";
import { enter } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { IndexCard } from "@/pages/figure-kit";

const TITLE_ID = "own-number-title";
/** Between one line and the next, in seconds. */
const LINE_STEP = 0.18;

/** In the order of linking, and whether the number is there (docs/ARCHITECTURE.md). */
const PARTIES = [
  { id: "telegram", hasNumber: true },
  { id: "device", hasNumber: true },
  { id: "stellar", hasNumber: false },
  { id: "mergen", hasNumber: false },
] as const;

function WhoGetsIt() {
  const copy = useSite().landing.ownNumber.figure;
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { amount: 0.4, once: true });
  const reduce = useReducedMotion();
  const shown = inView || Boolean(reduce);

  return (
    <div ref={ref}>
      <IndexCard tab={copy.title}>
        <div className="flex flex-wrap items-center justify-between gap-3 pb-5">
          <span className="text-[15px] leading-5 text-muted-foreground">{copy.yours}</span>
          <NumberChip e164={DEMO_NUMBER} />
        </div>
        <ul>
          {PARTIES.map(({ id, hasNumber }, i) => (
            <m.li
              key={id}
              initial={reduce ? false : { opacity: 0, y: 6 }}
              animate={shown ? { opacity: 1, y: 0 } : { opacity: 0, y: 6 }}
              transition={{ ...enter, delay: 0.15 + i * LINE_STEP }}
              className="flex items-center justify-between gap-4 border-t border-border py-4 last:pb-1"
            >
              <span className="min-w-0">
                <span className="block text-[15px] leading-5 font-semibold">
                  {copy.parties[id].name}
                </span>
                <span className="mt-1 block max-w-[34ch] text-[15px] leading-[22px] text-pretty text-muted-foreground">
                  {copy.parties[id].does}
                </span>
              </span>
              <span
                className={cn(
                  "flex w-[7.5rem] shrink-0 items-center gap-2 text-[13px] leading-[18px] font-medium sm:w-36",
                  hasNumber ? "text-number-ink" : "text-muted-foreground",
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    "size-2.5 shrink-0 rounded-full",
                    hasNumber ? "bg-number" : "ring-[1.5px] ring-muted-foreground/60 ring-inset",
                  )}
                />
                {copy.parties[id].number}
              </span>
            </m.li>
          ))}
        </ul>
      </IndexCard>
    </div>
  );
}

export function OwnNumber() {
  const copy = useSite().landing.ownNumber;
  return (
    <Section aria-labelledby={TITLE_ID}>
      <Container className="grid gap-10 lg:grid-cols-12 lg:items-center lg:gap-6">
        <div className="lg:order-2 lg:col-span-5 lg:col-start-8">
          <SectionHeading id={TITLE_ID} title={copy.title} lead={copy.lead} />
          <p className="mt-4 max-w-[42ch] text-lg leading-7 text-pretty text-muted-foreground">
            {copy.body}
          </p>
          <p className="mt-6 max-w-[42ch] border-l-2 border-border pl-4 text-[15px] leading-[22px] text-pretty text-muted-foreground">
            {copy.note}
          </p>
        </div>
        <div className="lg:order-1 lg:col-span-6">
          <WhoGetsIt />
        </div>
      </Container>
    </Section>
  );
}
