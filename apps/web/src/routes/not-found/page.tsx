import { NumberCard } from "@/components/mergen/number-card";
import {
  Container,
  LinkButton,
  OptionalImage,
  PageMeta,
  Section,
  SectionHeading,
  TextLink,
} from "@/components/site";
import { site } from "@/content/site";

const copy = site.notFound;

/** A greyed-out number card: a made-up demo number that nothing is linked to. */
function UnlinkedCard() {
  return (
    <div className="flex size-full items-center justify-center p-2 sm:p-6">
      <NumberCard
        e164={copy.cardNumber}
        state="revoked"
        className="w-full max-w-[380px] -rotate-2"
      />
    </div>
  );
}

export default function NotFoundPage() {
  return (
    <>
      <PageMeta title={copy.metaTitle} description={copy.metaDescription} />
      <Section aria-labelledby="not-found-title" className="flex flex-1 items-center">
        <Container className="grid items-center gap-y-10 md:grid-cols-12 md:gap-x-6">
          <div className="md:col-span-6">
            <SectionHeading id="not-found-title" as="h1" title={copy.title} lead={copy.body} />
            <div className="mt-10 flex flex-wrap items-center gap-x-7 gap-y-4">
              <LinkButton to="/">{copy.home}</LinkButton>
              <TextLink to="/app" standalone className="text-[15px] font-medium">
                {copy.demo}
              </TextLink>
            </div>
          </div>
          <div className="md:col-span-5 md:col-start-8">
            <OptionalImage
              src="/assets/not-found.webp"
              alt=""
              width={1200}
              height={1200}
              fallback={<UnlinkedCard />}
              // The drawn card is small inside its square, so only that case pulls the margins in.
              className="mx-auto w-full max-w-[440px] rounded-[28px] data-drawn:-my-16 md:max-w-none md:data-drawn:my-0"
            />
          </div>
        </Container>
      </Section>
    </>
  );
}
