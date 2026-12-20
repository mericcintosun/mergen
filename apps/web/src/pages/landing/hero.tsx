/**
 * The first screen: the promise on ink, beside a keypad that works. The ink is one very large
 * disc whose edge is the one arc of the page (./hero-ink.tsx); everything after it is on paper.
 */
import { useRef } from "react";
import { Container, LinkButton, SectionHeading, TextLink, textLinkClass } from "@/components/site";
import { useSite } from "@/i18n";
import { mainnet } from "@/lib/mainnet";
import { useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";
import { HeroDemo } from "./hero-demo";
import { HeroInk } from "./hero-ink";
import { MAIN_NETWORK_ID } from "./main-network";

export function Hero() {
  const { hero, mainnet: onMainnet } = useSite().landing;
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
            {/* Once the main network has facts to show: a plain line that leads to them. */}
            {mainnet && (
              <p className="mt-2 text-[13px] leading-[18px]">
                <a
                  href={`#${MAIN_NETWORK_ID}`}
                  className={cn(
                    textLinkClass,
                    "text-muted-foreground before:absolute before:inset-x-0 before:-bottom-0.5 before:h-px before:bg-current before:opacity-25 hover:text-foreground",
                  )}
                >
                  {onMainnet.heroLink}
                  <span aria-hidden className="absolute inset-x-0 -inset-y-[13px]" />
                </a>
              </p>
            )}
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
