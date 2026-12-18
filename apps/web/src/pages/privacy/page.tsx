/**
 * /privacy: what Mergen keeps, what it never keeps, what stays on the device, what everyone
 * can see and what is not real yet. Plain words; every line is true of the demo (see
 * docs/ARCHITECTURE.md).
 */
import { Container, Figure, Section, SectionHeading, TextLink } from "@/components/site";
import { DeviceFigure, KeptCard, NeverCard } from "./figures";
import { useSite } from "@/i18n";
import { cn } from "@/lib/utils";
import { panel } from "@/pages/figure-kit";

const subTitle =
  "text-[22px] leading-7 font-semibold tracking-[-0.01em] text-balance md:text-[28px] md:leading-[34px]";
/** One quiet line under a paragraph. */
const quiet =
  "mt-5 max-w-[44ch] border-l-2 border-border pl-4 text-[15px] leading-[22px] text-pretty text-muted-foreground";
const body =
  "mt-3 max-w-[44ch] text-base leading-[26px] text-pretty text-muted-foreground md:text-lg md:leading-7";

export default function PrivacyPage() {
  const copy = useSite().privacy;
  return (
    <>
      <Section aria-labelledby="privacy-title" className="pt-14 md:pt-24">
        <Container>
          <SectionHeading
            as="h1"
            id="privacy-title"
            measure="wide"
            title={copy.title}
            lead={copy.lead}
          />
        </Container>
      </Section>

      <Section aria-labelledby="privacy-keeps privacy-never">
        <Container className="grid gap-16 md:grid-cols-12 md:gap-6">
          <div className="flex flex-col gap-8 md:col-span-5">
            <div>
              <h2 id="privacy-keeps" className={subTitle}>
                {copy.keeps.title}
              </h2>
              <p className={body}>{copy.keeps.body}</p>
            </div>
            <KeptCard />
          </div>
          <div className="flex flex-col gap-8 md:col-span-5 md:col-start-7">
            <div>
              <h2 id="privacy-never" className={subTitle}>
                {copy.never.title}
              </h2>
              <p className={body}>{copy.never.body}</p>
            </div>
            <NeverCard />
          </div>
        </Container>
      </Section>

      <Section aria-labelledby="privacy-device">
        <Container className="grid items-center gap-10 md:grid-cols-12 md:gap-6">
          <div className="md:col-span-5">
            <h2 id="privacy-device" className={subTitle}>
              {copy.device.title}
            </h2>
            <p className={body}>{copy.device.body}</p>
            <p className={quiet}>{copy.device.note}</p>
          </div>
          <Figure
            caption={copy.device.figure.caption}
            className="items-center md:col-span-6 md:col-start-7"
          >
            <div className={cn(panel, "flex w-full justify-center px-5 py-12 sm:px-10 sm:py-16")}>
              <DeviceFigure />
            </div>
          </Figure>
        </Container>
      </Section>

      <Section aria-labelledby="privacy-everyone">
        <Container className="grid gap-3 md:grid-cols-12 md:gap-6">
          <h2 id="privacy-everyone" className={`${subTitle} md:col-span-5`}>
            {copy.everyone.title}
          </h2>
          <div className="md:col-span-6 md:col-start-7">
            <p className="max-w-[48ch] text-base leading-[26px] text-pretty text-muted-foreground md:text-lg md:leading-7">
              {copy.everyone.body}
            </p>
            <p className={quiet}>{copy.everyone.note}</p>
          </div>
        </Container>
      </Section>

      <Section tone="card" aria-labelledby="privacy-not-real">
        <Container className="grid gap-8 md:grid-cols-12 md:gap-6">
          <h2 id="privacy-not-real" className={`${subTitle} md:col-span-5`}>
            {copy.notReal.title}
          </h2>
          <ul className="flex flex-col md:col-span-6 md:col-start-7">
            {copy.notReal.items.map((item) => (
              <li
                key={item}
                className="border-b border-border py-4 text-base leading-[26px] first:pt-0 last:border-b-0 last:pb-0 md:text-lg md:leading-7"
              >
                {item}
              </li>
            ))}
          </ul>
        </Container>
      </Section>

      <Section aria-labelledby="privacy-questions">
        <Container className="grid gap-3 md:grid-cols-12 md:gap-6">
          <h2 id="privacy-questions" className={`${subTitle} md:col-span-5`}>
            {copy.questions.title}
          </h2>
          <div className="md:col-span-6 md:col-start-7">
            <p className="text-base leading-[26px] text-muted-foreground md:text-lg md:leading-7">
              {copy.questions.body}
            </p>
            <TextLink
              to="/how-it-works#questions"
              standalone
              className="mt-4 text-[15px] font-medium"
            >
              {copy.questions.link}
            </TextLink>
          </div>
        </Container>
      </Section>
    </>
  );
}
