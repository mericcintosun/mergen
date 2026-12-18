/** "Same person, same pictures." What a payer looks at before the money leaves. */
import { Container, Section, SectionHeading } from "@/components/site";
import { useSite } from "@/i18n";
import { PicturesFigure } from "./pictures-figure";

const TITLE_ID = "pictures-title";

export function SamePerson() {
  const copy = useSite().landing.pictures;
  return (
    <Section aria-labelledby={TITLE_ID}>
      <Container className="grid gap-10 lg:grid-cols-12 lg:items-center lg:gap-6">
        <div className="lg:col-span-4">
          <SectionHeading id={TITLE_ID} title={copy.title} lead={copy.lead} />
          <p className="mt-4 max-w-[42ch] text-lg leading-7 text-pretty text-muted-foreground">
            {copy.body}
          </p>
          <p className="mt-6 max-w-[42ch] border-l-2 border-border pl-4 text-[15px] leading-[22px] text-pretty text-muted-foreground">
            {copy.note}
          </p>
        </div>
        <div className="lg:col-span-7 lg:col-start-6">
          <PicturesFigure />
        </div>
      </Container>
    </Section>
  );
}
