/**
 * The landing page. One idea per section, plain words, and the product's own
 * parts as the pictures. Copy lives in src/content/landing.ts.
 *
 * The hero is set on ink, a very large disc whose edge is the one arc of the
 * page; everything after it is on paper (see ./hero-ink.tsx).
 */
import { useRef } from "react";
import {
  Container,
  Figure,
  LinkButton,
  OptionalImage,
  PageMeta,
  Section,
  SectionHeading,
  TextLink,
} from "@/components/site";
import { ClosingArt, PrivacyArt } from "@/components/landing/art";
import { Extras } from "@/components/landing/extras";
import { HeroDemo } from "@/components/landing/hero-demo";
import { SendFigure } from "@/components/landing/send-figure";
import { Story } from "@/components/landing/story";
import { closing, hero, landingMeta, noAddress, privacy } from "@/content/landing";
import { useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";
import { HeroInk } from "./hero-ink";

function Hero() {
  const text = useRef<HTMLDivElement>(null);
  // Side by side, the illustration sits on the ink with the text. Stacked, it
  // sits on the paper under the arc, in the look of the page.
  const sideBySide = useMediaQuery("(min-width: 1024px)");
  return (
    <section
      aria-labelledby="hero-title"
      data-slot="section"
      className="landing-hero pt-8 pb-11 md:pt-16 md:pb-[72px] lg:pt-20"
    >
      <Container>
        <div className="grid grid-cols-1 items-center lg:grid-cols-12 lg:gap-6">
          {/* "dark" sets this column, and everything in it, in the ink look. The text colour is
              named again because an inherited colour would still be the page's. */}
          <div ref={text} className="landing-hero-text dark relative text-foreground lg:col-span-6">
            <HeroInk anchor={text} />
            <SectionHeading as="h1" id="hero-title" title={hero.title} lead={hero.lead} />
            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4 md:mt-10">
              <LinkButton to="/app" className="h-12 px-6">
                {hero.primary}
              </LinkButton>
              <TextLink to="/how-it-works" standalone className="text-[15px] font-medium">
                {hero.secondary}
              </TextLink>
            </div>
            <p className="mt-5 text-[13px] leading-[18px] text-muted-foreground">{hero.note}</p>
          </div>
          <div
            className={cn(
              "landing-hero-demo text-foreground lg:col-span-5 lg:col-start-8",
              sideBySide && "dark",
            )}
          >
            <HeroDemo className="mx-auto max-w-[440px] lg:mr-0" />
          </div>
        </div>
      </Container>
    </section>
  );
}

function NoAddress() {
  return (
    <Section aria-labelledby="no-address-title">
      <Container>
        <SectionHeading id="no-address-title" title={noAddress.title} lead={noAddress.lead} />
        <Figure caption={noAddress.note} className="mt-10 gap-4 md:mt-14">
          <SendFigure />
        </Figure>
      </Container>
    </Section>
  );
}

function Privacy() {
  return (
    <Section tone="card" aria-labelledby="privacy-title">
      <Container>
        <div className="grid grid-cols-1 items-center gap-10 md:grid-cols-12 md:gap-6">
          <OptionalImage
            src={privacy.image.src}
            alt={privacy.image.alt}
            width={1200}
            height={1200}
            fallback={<PrivacyArt />}
            className="w-full max-w-[480px] rounded-[28px] md:col-span-5"
          />
          <div className="md:col-span-6 md:col-start-7">
            <h2
              id="privacy-title"
              className="text-[30px] leading-9 font-semibold tracking-[-0.015em] md:text-[40px] md:leading-[46px]"
            >
              {privacy.title}
            </h2>
            <ul className="mt-8 flex flex-col border-t border-border">
              {privacy.points.map((point) => (
                <li
                  key={point}
                  className="border-b border-border py-5 text-xl leading-[30px] font-medium tracking-[-0.01em] text-pretty md:text-[22px]"
                >
                  {point}
                </li>
              ))}
            </ul>
            <p className="mt-5 text-[13px] leading-[18px] text-muted-foreground">{privacy.note}</p>
            <TextLink to="/privacy" standalone className="mt-6 text-[15px] font-medium">
              {privacy.more}
            </TextLink>
          </div>
        </div>
      </Container>
    </Section>
  );
}

function Closing() {
  return (
    <Section aria-labelledby="closing-title">
      <Container>
        <div className="grid grid-cols-1 items-center gap-10 md:grid-cols-12 md:gap-6">
          <div className="md:col-span-5">
            <h2
              id="closing-title"
              className="text-[30px] leading-9 font-semibold tracking-[-0.015em] text-balance md:text-[40px] md:leading-[46px]"
            >
              {closing.title}
            </h2>
            <LinkButton to="/app" className="mt-8 h-12 px-6">
              {closing.primary}
            </LinkButton>
          </div>
          <OptionalImage
            src={closing.image.src}
            alt={closing.image.alt}
            width={1600}
            height={1067}
            fallback={<ClosingArt />}
            className="w-full rounded-[28px] md:col-span-6 md:col-start-7"
          />
        </div>
      </Container>
    </Section>
  );
}

export default function LandingPage() {
  return (
    <>
      <PageMeta description={landingMeta.description} />
      <Hero />
      <Story />
      <NoAddress />
      <Extras />
      <Privacy />
      <Closing />
    </>
  );
}
