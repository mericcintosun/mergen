/** The quiet end of the page: privacy, a line for people who build apps, and the way in. */
import {
  Container,
  LinkButton,
  OptionalImage,
  OutsideLink,
  Section,
  TextLink,
} from "@/components/site";
import { useSite } from "@/i18n";
import { ClosingArt, PrivacyArt } from "./art";

/** The guide for people who add paying by number to an app of their own. */
const GUIDE = "https://github.com/mericcintosun/mergen/blob/main/docs/INTEGRATE.md";

const title =
  "text-[30px] leading-9 font-semibold tracking-[-0.015em] text-balance md:text-[40px] md:leading-[46px]";

export function Privacy() {
  const { privacy } = useSite().landing;
  return (
    <Section tone="card" aria-labelledby="privacy-title">
      <Container className="grid items-center gap-10 md:grid-cols-12 md:gap-6">
        <div className="md:col-span-6">
          <h2 id="privacy-title" className={title}>
            {privacy.title}
          </h2>
          <ul className="mt-6 flex flex-col gap-2 text-lg leading-7 text-muted-foreground md:text-xl md:leading-[30px]">
            {privacy.points.map((point) => (
              <li key={point} className="max-w-[44ch] text-pretty">
                {point}
              </li>
            ))}
          </ul>
          <TextLink to="/privacy" standalone className="mt-7 text-[15px] font-medium">
            {privacy.more}
          </TextLink>
        </div>
        <OptionalImage
          src={privacy.image.src}
          alt={privacy.image.alt}
          width={1200}
          height={1200}
          fallback={<PrivacyArt />}
          className="w-full max-w-[380px] rounded-[28px] md:col-span-4 md:col-start-9"
        />
      </Container>
    </Section>
  );
}

/** One line, for the few readers it is for. */
export function Developers() {
  const { developers } = useSite().landing;
  return (
    <Section spacing="tight" aria-label={developers.line}>
      <Container>
        <p className="flex flex-wrap items-baseline gap-x-3 gap-y-2 text-base leading-6 text-muted-foreground">
          {developers.line}
          <OutsideLink href={GUIDE} className="text-[15px] font-medium">
            {developers.link}
          </OutsideLink>
        </p>
      </Container>
    </Section>
  );
}

export function Closing() {
  const { closing } = useSite().landing;
  return (
    <Section aria-labelledby="closing-title">
      <Container>
        <div className="grid grid-cols-1 items-center gap-10 md:grid-cols-12 md:gap-6">
          <div className="md:col-span-5">
            <h2 id="closing-title" className={title}>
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
