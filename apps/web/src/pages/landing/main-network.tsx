/**
 * "On Stellar’s main network, with real money." The product above, done for real: the made-up
 * number that the launch linked on the main network, the three pictures Stellar drew for it, and
 * what happened there, each step with its page on Stellar.
 *
 * Facts, not a drawing. They come from the launch's public record when the site is built
 * (src/lib/mainnet.ts), and a step that has not happened is not shown. Without that record the
 * section is not on the page at all. Nothing in it moves, and nothing is fetched.
 */
import { Ban } from "lucide-react";
import { NumberCard, Pictures } from "@/components/brand";
import { Container, OutsideLink, Section, SectionHeading } from "@/components/site";
import { useFormatLocale, useSite } from "@/i18n";
import { mainnet, txUrl, type Mainnet, type Step } from "@/lib/mainnet";
import { cn } from "@/lib/utils";
import { panel } from "@/pages/figure-kit";

/** Where the section is on the page. The line under the hero leads here. */
export const MAIN_NETWORK_ID = "main-network";
const TITLE_ID = "main-network-title";

/** Payments that Stellar refused: the point of the whole thing. */
const REFUSALS: ReadonlySet<Step["kind"]> = new Set(["refusedAfterMove", "refusedAfterTurnOff"]);

/**
 * A day in the reader's language. Counted in UTC, as Stellar counts it, so that the HTML of the
 * page and the app say the same day wherever the reader is.
 */
function useDay(): (iso: string) => string {
  const format = new Intl.DateTimeFormat(useFormatLocale(), {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return (iso) => format.format(new Date(iso));
}

/** The real link, as the app shows a number: the card, since when, and the three pictures. */
function RecordFigure({ facts }: { facts: Mainnet }) {
  const copy = useSite().landing.mainnet.figure;
  const day = useDay();
  const pictures =
    facts.mark === null ? undefined : (
      <div className="flex items-center justify-between gap-4">
        <p className="min-w-0">
          <span className="block text-[15px] leading-5 font-medium">{copy.pictures}</span>
          <span className="mt-0.5 block text-[13px] leading-[18px] text-pretty text-muted-foreground">
            {copy.picturesHint}
          </span>
        </p>
        <Pictures mark={facts.mark} appear={false} />
      </div>
    );
  return (
    <div className={cn(panel, "p-4 sm:p-8 lg:p-10")}>
      <p className="text-xs leading-4 font-medium text-muted-foreground">{copy.label}</p>
      <div className="mx-auto mt-4 max-w-[440px] pb-1 sm:mt-6">
        <NumberCard e164={facts.number} state="owned" footer={pictures}>
          <p className="flex h-9 items-center justify-between gap-3 text-[15px] leading-[22px]">
            <span className="text-muted-foreground">{copy.linkedSince}</span>
            <time dateTime={facts.linkedAt} className="font-medium whitespace-nowrap">
              {day(facts.linkedAt)}
            </time>
          </p>
        </NumberCard>
      </div>
    </div>
  );
}

/** Clay for what happened to a number, pine for money that reached a wallet, a bar for a refusal. */
function Marker({ kind }: { kind: Step["kind"] }) {
  if (REFUSALS.has(kind)) {
    return <Ban aria-hidden className="mt-[3px] size-4 shrink-0 lg:mt-0" strokeWidth={1.9} />;
  }
  return (
    <span aria-hidden className="flex h-[22px] w-4 shrink-0 items-center justify-center">
      <span className={cn("size-2.5 rounded-full", kind === "paid" ? "bg-wallet" : "bg-number")} />
    </span>
  );
}

/**
 * What happened on the main network, oldest first, each step with its page on Stellar. One line
 * a step on a wide screen, with the days and the links in columns; two lines on a phone.
 */
function Steps({ steps }: { steps: readonly Step[] }) {
  const copy = useSite().landing.mainnet.steps;
  const day = useDay();
  return (
    <div>
      <h3 className="text-[17px] leading-6 font-semibold">{copy.title}</h3>
      <ol className="mt-4 border-b border-border">
        {steps.map((step) => (
          <li
            key={step.tx}
            className="flex gap-3 border-t border-border py-4 lg:items-center lg:gap-4 lg:py-3.5"
          >
            <Marker kind={step.kind} />
            <div className="min-w-0 flex-1 lg:flex lg:items-center lg:gap-8">
              <p className="text-[15px] leading-[22px] text-pretty lg:flex-1">
                {copy[step.kind]}
                {REFUSALS.has(step.kind) && (
                  <>
                    {" "}
                    <span className="font-medium">{copy.refused}</span>
                  </>
                )}
              </p>
              <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] leading-5 text-muted-foreground lg:mt-0 lg:shrink-0 lg:flex-nowrap lg:gap-x-8">
                <time dateTime={step.at} className="lg:w-44 lg:text-right">
                  {day(step.at)}
                </time>
                <OutsideLink
                  href={txUrl(step.tx)}
                  className="text-[14px] leading-5 font-medium text-muted-foreground hover:text-foreground"
                >
                  {copy.view}
                  {/* Which step, for a screen reader: every link here has the same words. */}
                  <span className="sr-only">: {copy[step.kind]}</span>
                </OutsideLink>
              </p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** The section, or nothing when this build has no facts from the main network. */
export function MainNetwork({ facts = mainnet }: { facts?: Mainnet | null }) {
  const copy = useSite().landing.mainnet;
  if (!facts) return null;
  return (
    <Section id={MAIN_NETWORK_ID} aria-labelledby={TITLE_ID}>
      <Container>
        <div className="grid gap-10 lg:grid-cols-12 lg:items-center lg:gap-6">
          <div className="lg:col-span-5">
            <SectionHeading id={TITLE_ID} title={copy.title} lead={copy.lead} />
            <p className="mt-6 max-w-[42ch] border-l-2 border-border pl-4 text-[15px] leading-[22px] text-pretty text-muted-foreground">
              {copy.note}
            </p>
          </div>
          <div className="lg:col-span-6 lg:col-start-7">
            <RecordFigure facts={facts} />
          </div>
        </div>
        <div className="mt-12 lg:mt-16">
          <Steps steps={facts.steps} />
        </div>
      </Container>
    </Section>
  );
}
