/**
 * "Where Mergen can go next." Three examples for people who build apps, on Stellar's test
 * network. A payment that two people of a company approve on different days is stopped, because
 * the number has moved in between. A wallet paid by number pays a shop's QR code through Gaian,
 * and a business pays people by number from a Fystack wallet. None of them is in the app. Each
 * part says so, and whether it works today, in its own quiet line.
 *
 * Each part has a still drawing of the product's own parts (./partner-figures.tsx). The companies
 * are named in words only: there is no permission to show their logos. Each part links to its
 * example on GitHub and, once ./partners.ts has one, to a real payment of that example on
 * Stellar's test network. Nothing in it moves, and nothing is fetched.
 */
import { Container, OutsideLink, Section, SectionHeading } from "@/components/site";
import { useSite } from "@/i18n";
import { ApprovalsFigure, ShopFigure, TeamFigure } from "./partner-figures";
import { PARTNERS, testnetTxUrl, type Partner } from "./partners";

const SECTION_ID = "examples";
const TITLE_ID = "examples-title";

const FIGURES = { approvals: ApprovalsFigure, gaian: ShopFigure, fystack: TeamFigure } as const;

/** What an example does, how far it is, and the links to check it. */
function Words({ partner }: { partner: Partner }) {
  const copy = useSite().landing.partners;
  const words = copy[partner.id];
  return (
    <>
      <h3 className="mt-6 text-xl leading-7 font-semibold text-balance md:text-2xl md:leading-8">
        {words.title}
      </h3>
      <p className="mt-3 max-w-[46ch] text-base leading-[26px] text-pretty">{words.body}</p>
      <p className="mt-5 max-w-[46ch] self-start border-l-2 border-border pl-4 text-[15px] leading-[22px] text-pretty text-muted-foreground">
        {words.status}
      </p>
      <p className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3 self-start">
        <OutsideLink href={partner.example} className="text-[15px] leading-5 font-medium">
          {copy.example}
          {/* Which one, for a screen reader: every part has the same link words. */}
          <span className="sr-only">: {words.title}</span>
        </OutsideLink>
        {partner.tx && (
          <OutsideLink
            href={testnetTxUrl(partner.tx)}
            className="text-[15px] leading-5 font-medium text-muted-foreground hover:text-foreground"
          >
            {copy.view}
            <span className="sr-only">: {words.title}</span>
          </OutsideLink>
        )}
      </p>
    </>
  );
}

/** An example in a row of its own: the words, and beside them the drawing. */
function WidePart({ partner }: { partner: Partner }) {
  const Figure = FIGURES[partner.id];
  return (
    <div className="grid lg:grid-cols-12 lg:items-center lg:gap-6">
      <div className="min-w-0 lg:order-2 lg:col-span-6 lg:col-start-7">
        <Figure />
      </div>
      <div className="min-w-0 lg:order-1 lg:col-span-5 lg:-mt-6">
        <Words partner={partner} />
      </div>
    </div>
  );
}

/**
 * An example beside another one. The two share five rows, so their drawings, titles, words,
 * status lines and links line up.
 */
function Part({ partner }: { partner: Partner }) {
  const Figure = FIGURES[partner.id];
  return (
    <div className="min-w-0 md:row-span-5 md:grid md:grid-rows-subgrid">
      <Figure />
      <Words partner={partner} />
    </div>
  );
}

export function PartnerExamples({ partners = PARTNERS }: { partners?: readonly Partner[] }) {
  const copy = useSite().landing.partners;
  const [first, ...others] = partners;
  return (
    <Section id={SECTION_ID} aria-labelledby={TITLE_ID}>
      <Container>
        <SectionHeading id={TITLE_ID} title={copy.title} lead={copy.lead} />
        <div className="mt-10 md:mt-14">{first && <WidePart partner={first} />}</div>
        <div className="mt-14 grid gap-12 md:mt-20 md:grid-cols-2 md:gap-x-8 md:gap-y-0 lg:gap-x-12">
          {others.map((partner) => (
            <Part key={partner.id} partner={partner} />
          ))}
        </div>
      </Container>
    </Section>
  );
}
