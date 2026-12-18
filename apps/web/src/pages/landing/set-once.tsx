/**
 * "Set it once." A monthly payment, as a page of a small account book: one column for each
 * wallet, one line for each month. The payments move to the second column when the person
 * changes wallets, and end when they turn the number off. A picture; nothing is sent.
 */
import { useRef, type ReactNode } from "react";
import { m, useInView, useReducedMotion } from "motion/react";
import { NumberChip } from "@/components/brand";
import { Container, Section, SectionHeading } from "@/components/site";
import { useSite } from "@/i18n";
import { DEMO_NUMBER } from "@/lib/demo";
import { enter } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { IndexCard } from "@/pages/figure-kit";
import { formatMoney } from "@/state/money";

const TITLE_ID = "monthly-title";
const AMOUNT = 50;
/** Between one line of the book and the next, in seconds. */
const LINE_STEP = 0.14;

/** The lines, in order: a month and the column it was paid into, or something that happened. */
const LINES = [
  { month: 0, column: "first" },
  { month: 1, column: "first" },
  { event: "moved" },
  { month: 2, column: "next" },
  { month: 3, column: "next" },
  { event: "off" },
  { month: 4, column: null },
] as const;

const columns = "grid grid-cols-[1fr_1fr_1fr] items-center gap-2";

function ColumnHead({ children }: { children: ReactNode }) {
  return (
    <span className="flex items-center gap-2 text-[13px] leading-[18px] font-medium">
      <span aria-hidden className="size-2.5 shrink-0 rounded-[3px] bg-wallet" />
      {children}
    </span>
  );
}

function MonthlyFigure() {
  const copy = useSite().landing.monthly.figure;
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { amount: 0.4, once: true });
  const reduce = useReducedMotion();
  const shown = inView || Boolean(reduce);
  const money = formatMoney(AMOUNT, "USDC");

  return (
    <div ref={ref} aria-hidden>
      <IndexCard tab={copy.title}>
        <div className="flex flex-wrap items-center justify-between gap-3 pb-5">
          <span className="font-mono text-[32px] leading-10 font-medium tracking-[-0.02em] nums">
            {money}
          </span>
          <NumberChip e164={DEMO_NUMBER} className="max-sm:text-[13px]" />
        </div>
        <div className={cn(columns, "border-t border-border py-3")}>
          <span className="text-[13px] leading-[18px] text-muted-foreground">{copy.month}</span>
          <ColumnHead>{copy.first}</ColumnHead>
          <ColumnHead>{copy.next}</ColumnHead>
        </div>
        <ul className="border-t border-border pt-1">
          {LINES.map((line, i) => (
            <m.li
              key={i}
              initial={reduce ? false : { opacity: 0, y: 6 }}
              animate={shown ? { opacity: 1, y: 0 } : { opacity: 0, y: 6 }}
              transition={{ ...enter, delay: 0.15 + i * LINE_STEP }}
            >
              {"event" in line ? (
                <span className="flex h-11 items-center gap-3 text-[13px] leading-[18px] font-medium text-number-ink">
                  <span className="size-2.5 shrink-0 rounded-full bg-number" />
                  {line.event === "moved" ? copy.moved : copy.off}
                  <span className="h-px min-w-4 flex-1 bg-border" />
                </span>
              ) : (
                <span className={cn(columns, "h-11 text-[15px] leading-5")}>
                  <span>{copy.months[line.month]}</span>
                  {line.column === null ? (
                    <span className="col-span-2 text-muted-foreground">{copy.nothingSent}</span>
                  ) : (
                    <span
                      className={cn(
                        "flex h-7 w-fit items-center rounded-full bg-wallet-tint px-3 font-mono text-[14px] font-medium text-wallet-ink nums",
                        line.column === "next" && "col-start-3",
                      )}
                    >
                      {money}
                    </span>
                  )}
                </span>
              )}
            </m.li>
          ))}
        </ul>
      </IndexCard>
    </div>
  );
}

export function SetOnce() {
  const copy = useSite().landing.monthly;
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
          <MonthlyFigure />
        </div>
      </Container>
    </Section>
  );
}
