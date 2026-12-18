/**
 * "How it is different." Four ways to be paid, in words and not in ticks, so each one can be
 * right about what it is good at. A table on a wide screen; on a narrow one, the number beside
 * one other way at a time.
 */
import { useState } from "react";
import { Container, Section, SectionHeading } from "@/components/site";
import { useSite } from "@/i18n";
import { cn } from "@/lib/utils";
import { Choice } from "@/pages/choice";

const TITLE_ID = "compare-title";

type WayId = "address" | "username" | "link";

/** The clay dot of a phone number: the column is about one. */
function NumberDot() {
  return <span aria-hidden className="mb-2.5 block size-2.5 rounded-full bg-number" />;
}

const cell = "px-4 py-5 align-top text-[15px] leading-[22px]";

function WideTable() {
  const copy = useSite().landing.compare;
  return (
    <div className="relative hidden lg:block">
      {/* The card the last column stands on: one fifth of the table, a little taller than it. */}
      <div
        aria-hidden
        className="absolute -inset-y-3 right-0 w-1/5 rounded-[20px] bg-card shadow-lift"
      />
      <table className="relative w-full table-fixed border-collapse text-left">
        <thead>
          <tr>
            <td className="w-1/5" />
            {copy.ways.map((way) => (
              <th
                key={way.id}
                scope="col"
                className="px-4 pt-3 pb-5 align-bottom text-[17px] leading-6 font-semibold text-balance"
              >
                {way.name}
              </th>
            ))}
            <th
              scope="col"
              className="px-5 pt-3 pb-5 align-bottom text-[17px] leading-6 font-semibold text-balance"
            >
              <NumberDot />
              {copy.mergen}
            </th>
          </tr>
        </thead>
        <tbody>
          {copy.rows.map((row) => (
            <tr key={row.id} className="border-t border-border">
              <th scope="row" className={cn(cell, "pl-0 font-medium")}>
                {row.question}
              </th>
              {copy.ways.map((way) => (
                <td key={way.id} className={cn(cell, "text-muted-foreground")}>
                  {row[way.id]}
                </td>
              ))}
              <td className={cn(cell, "px-5 font-medium")}>{row.mergen}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function NarrowTable() {
  const copy = useSite().landing.compare;
  const [id, setId] = useState<WayId>("address");
  const way = copy.ways.find((w) => w.id === id)!;
  return (
    <div className="lg:hidden">
      <Choice<WayId>
        label={copy.choose}
        options={copy.ways.map((w) => ({ id: w.id, label: w.name }))}
        value={id}
        onChange={setId}
        stacked="max-sm:w-full max-sm:flex-col"
      />
      <div className="relative mt-8">
        <div
          aria-hidden
          className="absolute -inset-y-2 right-0 w-1/2 rounded-[20px] bg-card shadow-lift"
        />
        <table className="relative w-full table-fixed border-collapse text-left">
          <thead>
            <tr>
              <th scope="col" className="pt-3 pr-4 pb-4 align-bottom text-base leading-[22px]">
                <span className="font-semibold">{way.name}</span>
              </th>
              <th scope="col" className="px-4 pt-3 pb-4 align-bottom text-base leading-[22px]">
                <NumberDot />
                <span className="font-semibold">{copy.mergen}</span>
              </th>
            </tr>
          </thead>
          {copy.rows.map((row) => (
            <tbody key={row.id} className="border-t border-border">
              <tr>
                <th
                  scope="rowgroup"
                  colSpan={2}
                  className="pt-4 pr-[calc(50%+16px)] text-[13px] leading-[18px] font-normal text-muted-foreground"
                >
                  {row.question}
                </th>
              </tr>
              <tr>
                <td className="pt-1 pr-4 pb-4 align-top text-[15px] leading-[22px]">
                  {row[way.id]}
                </td>
                <td className="px-4 pt-1 pb-4 align-top text-[15px] leading-[22px] font-medium">
                  {row.mergen}
                </td>
              </tr>
            </tbody>
          ))}
        </table>
      </div>
    </div>
  );
}

export function Compare() {
  const copy = useSite().landing.compare;
  return (
    <Section aria-labelledby={TITLE_ID}>
      <Container>
        <SectionHeading id={TITLE_ID} title={copy.title} lead={copy.lead} />
        <div className="mt-10 md:mt-14">
          <WideTable />
          <NarrowTable />
        </div>
      </Container>
    </Section>
  );
}
