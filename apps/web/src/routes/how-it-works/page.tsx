/**
 * /how-it-works: four illustrated steps and plain-word questions. The figures
 * are drawn in code from the product's own pieces, so all four match and move.
 */
import type { ReactNode } from "react";
import { Container, Faq, LinkButton, PageMeta, Section, SectionHeading } from "@/components/site";
import { OffFigure, PaidFigure, PayFigure, TakeFigure } from "@/components/pages/step-figures";
import { howItWorks as copy } from "@/content/how-it-works";
import { cn } from "@/lib/utils";

const FIGURES: Record<string, () => ReactNode> = {
  take: () => <TakeFigure />,
  paid: () => <PaidFigure />,
  pay: () => <PayFigure />,
  off: () => <OffFigure />,
};

/** The step number, on a thread that joins the four steps (desktop). */
function StepRail({ n, first, last }: { n: number; first: boolean; last: boolean }) {
  return (
    <div aria-hidden className="hidden w-9 shrink-0 flex-col items-center self-stretch md:flex">
      <span className={cn("w-px flex-1 bg-foreground/15", first && "invisible")} />
      <span className="my-3 flex size-9 items-center justify-center rounded-full bg-card text-[15px] font-semibold shadow-card nums">
        {n}
      </span>
      <span className={cn("w-px flex-1 bg-foreground/15", last && "invisible")} />
    </div>
  );
}

export default function HowItWorksPage() {
  const steps = copy.steps;
  return (
    <>
      <PageMeta title={copy.meta.title} description={copy.meta.description} />

      <Section aria-labelledby="how-title" className="pt-14 md:pt-24 md:pb-8">
        <Container>
          <SectionHeading
            as="h1"
            id="how-title"
            measure="wide"
            title={copy.title}
            lead={copy.lead}
          />
        </Container>
      </Section>

      <Container>
        <ol>
          {steps.map((step, i) => (
            <li
              key={step.id}
              id={step.id}
              aria-labelledby={`${step.id}-title`}
              className="grid scroll-mt-24 gap-7 py-10 md:grid-cols-12 md:gap-6 md:py-0"
            >
              <div className="flex gap-6 md:col-span-5">
                <StepRail n={i + 1} first={i === 0} last={i === steps.length - 1} />
                {/* On desktop the title sits on the row's centre line, level with the rail number. */}
                <div className="md:grid md:grid-rows-[1fr_auto_1fr] md:py-14">
                  <h2
                    id={`${step.id}-title`}
                    className="flex items-baseline gap-3 text-[30px] leading-9 font-semibold tracking-[-0.015em] text-balance md:row-start-2 md:text-[32px] md:leading-[38px] lg:text-[40px] lg:leading-[46px]"
                  >
                    <span className="text-muted-foreground md:hidden">{i + 1}.</span>
                    {step.title}
                  </h2>
                  <div className="md:row-start-3">
                    <p className="mt-4 max-w-[34ch] text-lg leading-7 text-pretty text-muted-foreground md:text-xl md:leading-[30px]">
                      {step.body}
                    </p>
                    {"note" in step && step.note && (
                      <p className="mt-5 max-w-[40ch] border-l-2 border-border pl-3 text-sm leading-5 text-muted-foreground">
                        {step.note}
                      </p>
                    )}
                  </div>
                </div>
              </div>
              <div className="md:col-span-6 md:col-start-7 md:py-14">{FIGURES[step.id]?.()}</div>
            </li>
          ))}
        </ol>
      </Container>

      <Section id="questions" aria-labelledby="faq-title">
        <Container className="grid gap-8 md:grid-cols-12 md:gap-6">
          <div className="md:col-span-4">
            <SectionHeading id="faq-title" title={copy.faqTitle} />
          </div>
          <div className="md:col-span-8">
            <Faq items={copy.faq} />
          </div>
        </Container>
      </Section>

      <Section tone="card" aria-labelledby="how-closing">
        <Container className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
          <SectionHeading id="how-closing" title={copy.closing.title} lead={copy.closing.body} />
          <LinkButton to="/app">{copy.closing.cta}</LinkButton>
        </Container>
      </Section>
    </>
  );
}
