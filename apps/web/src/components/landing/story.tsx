import { useRef, useState } from "react";
import { m, useInView, useMotionValueEvent, useReducedMotion, useScroll } from "motion/react";
import { Container, Section, SectionHeading } from "@/components/site";
import { useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";
import { steps as copy } from "@/content/landing";
import { StoryFigure, type StoryStep } from "./story-figure";

const TITLE_ID = "steps-title";

function toStep(p: number): StoryStep {
  // Before the list reaches the reading line the figure waits, empty. Then each
  // step owns the stretch of scroll where its own block sits on the line, so the
  // active text is always on screen.
  if (p <= 0) return -1;
  return Math.min(2, Math.floor(p * 3)) as StoryStep;
}

/** Desktop: one sticky figure changes as the three short steps scroll past. */
function StorySticky() {
  const stepsRef = useRef<HTMLOListElement>(null);
  const { scrollYProgress } = useScroll({
    target: stepsRef,
    offset: ["start 55%", "end 55%"],
  });
  const [step, setStep] = useState<StoryStep>(() => toStep(scrollYProgress.get()));
  useMotionValueEvent(scrollYProgress, "change", (p) => setStep(toStep(p)));
  const active = Math.max(step, 0);
  // The figure waits, empty, until most of it is on screen, so the first
  // change (the number linking to the wallet) is never played out of sight.
  const figureRef = useRef<HTMLDivElement>(null);
  const figureSeen = useInView(figureRef, { amount: 0.8, once: true });

  return (
    // Pulled up beside the title: the first step sits close under it.
    <div className="-mt-[14vh] grid grid-cols-12 gap-6">
      <ol ref={stepsRef} className="relative col-span-5">
        {/* The reading rail: a hairline that fills as the story is read. */}
        <span aria-hidden className="absolute top-[30vh] bottom-[30vh] left-[5px] w-px bg-border">
          <m.span
            className="absolute inset-0 origin-top bg-foreground"
            style={{ scaleY: scrollYProgress }}
          />
        </span>
        {copy.items.map((item, i) => (
          <li key={item.title} className="relative flex min-h-[60vh] items-center pl-12">
            <span
              aria-hidden
              className={cn(
                "absolute top-1/2 left-0 size-[11px] -translate-y-1/2 rounded-full border transition-colors duration-200",
                i <= step ? "border-foreground bg-foreground" : "border-input bg-background",
              )}
            />
            {/* The step being read is in ink; the others step back to grey, which still reads well. */}
            <div
              data-active={i === active}
              aria-current={i === active ? "step" : undefined}
              className="group/step"
            >
              <h3 className="text-[28px] leading-[34px] font-semibold tracking-[-0.015em] text-muted-foreground/90 transition-colors duration-300 group-data-[active=true]/step:text-foreground">
                {item.title}
              </h3>
              <p className="mt-3 max-w-[34ch] text-lg leading-7 text-pretty text-muted-foreground transition-colors duration-300 group-data-[active=true]/step:text-foreground/85">
                {item.body}
              </p>
            </div>
          </li>
        ))}
      </ol>
      <div className="col-span-6 col-start-7">
        <div className="sticky top-[72px] flex h-[calc(100svh-72px)] items-center">
          <div ref={figureRef} className="w-full">
            <StoryFigure step={figureSeen || step > 0 ? step : -1} />
          </div>
        </div>
      </div>
    </div>
  );
}

/** A step with its own figure, which plays its change once when it scrolls into view. */
type StepCopy = (typeof copy.items)[number];

function StackedStep({
  item,
  index,
  animated,
}: {
  item: StepCopy;
  index: number;
  animated: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { amount: 0.6, once: true });
  const step = (animated && !inView ? index - 1 : index) as StoryStep;
  return (
    <li className="flex flex-col gap-6 lg:grid lg:grid-cols-12 lg:items-center">
      <div className="lg:col-span-5">
        <h3 className="text-[22px] leading-7 font-semibold tracking-[-0.01em] md:text-[28px] md:leading-[34px]">
          {item.title}
        </h3>
        <p className="mt-2 max-w-[40ch] text-base leading-[26px] text-pretty text-muted-foreground md:text-lg md:leading-7">
          {item.body}
        </p>
      </div>
      <div ref={ref} className="max-w-[560px] lg:col-span-6 lg:col-start-7 lg:max-w-none">
        <StoryFigure step={step} />
      </div>
    </li>
  );
}

/** Phones, tablets and reduced motion: three figures, one under each step. */
function StoryStacked({ animated }: { animated: boolean }) {
  return (
    <ol className="mt-10 flex flex-col gap-16 md:mt-14">
      {copy.items.map((item, i) => (
        <StackedStep key={item.title} item={item} index={i} animated={animated} />
      ))}
    </ol>
  );
}

export function Story() {
  const reduce = useReducedMotion();
  const wide = useMediaQuery("(min-width: 1024px)");
  const sticky = wide && !reduce;
  return (
    // The sticky story already ends in air, so it drops its own bottom space.
    <Section aria-labelledby={TITLE_ID} className={sticky ? "pb-0 md:pb-0" : undefined}>
      <Container>
        <SectionHeading id={TITLE_ID} title={copy.title} />
        {sticky ? <StorySticky /> : <StoryStacked animated={!reduce} />}
      </Container>
    </Section>
  );
}
