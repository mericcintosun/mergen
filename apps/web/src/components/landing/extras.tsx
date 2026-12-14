import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { AnimatePresence, m, useInView, useReducedMotion } from "motion/react";
import { ArrowDownLeft, ArrowUpRight, Link2, Search } from "lucide-react";
import { DrawnCheck, Flag } from "@/components/mergen";
import { Container, Section, SectionHeading } from "@/components/site";
import { formatPhone } from "@/lib/format";
import { enter, exit, settle, snap } from "@/lib/motion";
import { useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";
import { DEMO_NUMBER, extras as copy } from "@/content/landing";
import { formatMoney } from "@/state/money";

const TITLE_ID = "extras-title";
/** How long each picture stays up while the section shows itself once. */
const TOUR_STEP_MS = 2400;

type ExtraId = (typeof copy.items)[number]["id"];

const card = "w-full max-w-[340px] rounded-[20px] bg-card p-5 shadow-lift lg:max-w-[392px] lg:p-6";
const label = "text-[13px] leading-[18px] font-medium text-muted-foreground";

/** Where the money comes from: our test wallet, or the visitor's own. */
function WalletFigure() {
  const reduce = useReducedMotion();
  const [own, setOwn] = useState(Boolean(reduce));
  useEffect(() => {
    if (reduce) return;
    const t = window.setTimeout(() => setOwn(true), 700);
    return () => window.clearTimeout(t);
  }, [reduce]);
  const f = copy.figure;
  const options = [
    { title: f.testWallet, hint: f.testWalletHint, on: !own },
    { title: f.ownWallet, hint: f.ownWalletHint, on: own },
  ];
  return (
    <div className={card}>
      <p className={label}>{f.from}</p>
      <ul className="mt-3 flex flex-col gap-2">
        {options.map((o) => (
          <li
            key={o.title}
            className={cn(
              "relative flex items-center gap-3 rounded-2xl px-3.5 py-3 transition-colors duration-300",
              o.on ? "bg-wallet-tint/70" : "bg-transparent",
            )}
          >
            {o.on && (
              <m.span
                layoutId="extras-wallet-ring"
                transition={snap}
                className="absolute inset-0 rounded-2xl ring-[1.5px] ring-wallet/70 ring-inset"
              />
            )}
            <span
              className={cn(
                "grid size-9 shrink-0 place-items-center rounded-xl transition-colors duration-300",
                o.on ? "bg-wallet" : "bg-muted",
              )}
            >
              <span
                className={cn(
                  "size-3 rounded-[4px] transition-colors duration-300",
                  o.on ? "bg-wallet-tint" : "bg-foreground/25",
                )}
              />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] leading-5 font-medium">{o.title}</span>
              <span className="block text-[13px] leading-[18px] text-muted-foreground">
                {o.hint}
              </span>
            </span>
            <span className="grid size-5 place-items-center text-wallet-ink">
              {o.on && <DrawnCheck size={16} />}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Money that arrived, each with the note the payer wrote. */
function NoteFigure() {
  const f = copy.figure;
  const rows = [
    { amount: 10, note: f.notes[0], when: f.justNow },
    { amount: 5, note: f.notes[1], when: f.minutesAgo },
  ];
  return (
    <div className={card}>
      <div className="flex items-baseline justify-between">
        <p className={label}>{f.received}</p>
        <p className="font-mono text-[22px] leading-7 font-medium tracking-[-0.02em] nums">
          {formatMoney(
            rows.reduce((sum, row) => sum + row.amount, 0),
            "USDC",
          )}
        </p>
      </div>
      <ul className="mt-3 border-t border-border">
        {rows.map((row, i) => (
          <m.li
            key={row.note}
            className="border-b border-border py-3 last:border-b-0 last:pb-0"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0, transition: { ...enter, delay: 0.12 + i * 0.1 } }}
          >
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-mono text-[15px] leading-5 font-medium text-wallet-ink nums">
                +{formatMoney(row.amount, "USDC")}
              </span>
              <span className="text-[13px] leading-[18px] text-muted-foreground">{row.when}</span>
            </div>
            <p className="mt-0.5 text-[15px] leading-[22px]">{row.note}</p>
          </m.li>
        ))}
      </ul>
    </div>
  );
}

/** The country list: a flag, a name and a calling code on every row. */
function CountryFigure() {
  const f = copy.figure;
  return (
    <div className={cn(card, "p-3")}>
      <div className="flex h-11 items-center gap-2.5 rounded-xl bg-muted/70 px-3 text-[15px] leading-5 text-muted-foreground">
        <Search aria-hidden className="size-4" strokeWidth={1.75} />
        {f.countrySearch}
      </div>
      <ul className="mt-1.5 flex flex-col">
        {f.countries.map((c, i) => (
          <m.li
            key={c.code}
            className={cn(
              "flex h-12 items-center gap-3 rounded-xl px-3",
              i === 0 && "bg-secondary",
            )}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0, transition: { ...enter, delay: 0.08 + i * 0.06 } }}
          >
            <Flag country={c.code} />
            <span className="min-w-0 flex-1 truncate text-[15px] leading-5 font-medium">
              {c.name}
            </span>
            <span className="font-mono text-[13px] leading-[18px] text-muted-foreground nums">
              {c.dial}
            </span>
          </m.li>
        ))}
      </ul>
    </div>
  );
}

/** The activity list, newest first. */
function ActivityFigure() {
  const f = copy.figure;
  const number = formatPhone(DEMO_NUMBER);
  const rows: { icon: ReactNode; title: string; sub: string; tone: string }[] = [
    {
      icon: <ArrowDownLeft className="size-4" strokeWidth={2} />,
      title: f.activity.received,
      sub: f.notes[0],
      tone: "text-wallet-ink",
    },
    {
      icon: <ArrowUpRight className="size-4" strokeWidth={2} />,
      title: `${f.activity.sent} ${f.activity.to} ${number}`,
      sub: f.notes[1],
      tone: "text-foreground",
    },
    {
      icon: <Link2 className="size-4" strokeWidth={2} />,
      title: `${f.activity.linked} ${number}`,
      sub: f.minutesAgo,
      tone: "text-number-ink",
    },
  ];
  return (
    <div className={cn(card, "py-2")}>
      <ul>
        {rows.map((row, i) => (
          <m.li
            key={i}
            className="flex gap-3 border-b border-border py-3 last:border-b-0"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0, transition: { ...enter, delay: 0.08 + i * 0.08 } }}
          >
            <span className={cn("mt-0.5 shrink-0", row.tone)}>{row.icon}</span>
            <span className="min-w-0">
              <span className="block text-[15px] leading-6 font-medium">{row.title}</span>
              <span className="block text-[13px] leading-[18px] text-muted-foreground">
                {row.sub}
              </span>
            </span>
          </m.li>
        ))}
      </ul>
    </div>
  );
}

const FIGURES: Record<ExtraId, () => ReactNode> = {
  wallet: WalletFigure,
  note: NoteFigure,
  country: CountryFigure,
  activity: ActivityFigure,
};

const stage =
  "grid place-items-center rounded-[28px] bg-secondary/80 p-6 shadow-[inset_0_0_0_1px_var(--border)] sm:p-10";

/** Wide screens: a list on the left chooses the picture on the right. */
function ExtrasTabs() {
  const baseId = useId();
  const stageRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const reduce = useReducedMotion();
  const seen = useInView(stageRef, { amount: 0.6, once: true });
  const [active, setActive] = useState(0);
  // The section shows each picture once when it first comes into view, then rests on the
  // first. Anything the visitor does stops that at once.
  const [touring, setTouring] = useState(false);
  const toured = useRef(false);

  useEffect(() => {
    if (!seen || reduce || toured.current) return;
    toured.current = true;
    setTouring(true);
  }, [seen, reduce]);

  useEffect(() => {
    if (!touring) return;
    const t = window.setTimeout(() => {
      const next = (active + 1) % copy.items.length;
      setActive(next);
      if (next === 0) setTouring(false);
    }, TOUR_STEP_MS);
    return () => window.clearTimeout(t);
  }, [touring, active]);

  function choose(index: number) {
    setTouring(false);
    setActive(index);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const last = copy.items.length - 1;
    const moves: Record<string, number> = {
      ArrowDown: active === last ? 0 : active + 1,
      ArrowRight: active === last ? 0 : active + 1,
      ArrowUp: active === 0 ? last : active - 1,
      ArrowLeft: active === 0 ? last : active - 1,
      Home: 0,
      End: last,
    };
    const next = moves[event.key];
    if (next === undefined) return;
    event.preventDefault();
    choose(next);
    tabRefs.current[next]?.focus();
  }

  const current = copy.items[active]!;
  const Figure = FIGURES[current.id];

  return (
    <div className="mt-14 grid grid-cols-12 items-center gap-6">
      <div
        role="tablist"
        aria-label={copy.tabs}
        aria-orientation="vertical"
        onKeyDown={onKeyDown}
        className="col-span-5 flex flex-col"
      >
        {copy.items.map((item, i) => {
          const on = i === active;
          return (
            <button
              key={item.id}
              ref={(el) => {
                tabRefs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`${baseId}-tab-${item.id}`}
              aria-selected={on}
              aria-controls={`${baseId}-panel`}
              tabIndex={on ? 0 : -1}
              data-active={on}
              onClick={() => choose(i)}
              onPointerEnter={(event) => {
                if (event.pointerType === "mouse") choose(i);
              }}
              className="group/tab relative cursor-pointer rounded-r-xl py-4 pr-4 pl-6 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              {/* The rail: a hairline with one ink mark that slides to the chosen row. */}
              <span aria-hidden className="absolute inset-y-0 left-0 w-px bg-border" />
              {on && (
                <m.span
                  aria-hidden
                  layoutId="extras-mark"
                  transition={reduce ? { duration: 0 } : snap}
                  className="absolute inset-y-3 left-[-0.5px] w-0.5 rounded-full bg-foreground"
                />
              )}
              <span className="block text-[22px] leading-7 font-semibold tracking-[-0.01em] text-muted-foreground/90 transition-colors duration-200 group-data-[active=true]/tab:text-foreground">
                {item.title}
              </span>
              <span className="mt-1 block max-w-[38ch] text-[15px] leading-[22px] text-pretty text-muted-foreground transition-colors duration-200 group-data-[active=true]/tab:text-foreground/85">
                {item.body}
              </span>
            </button>
          );
        })}
      </div>

      <div
        ref={stageRef}
        role="tabpanel"
        id={`${baseId}-panel`}
        aria-labelledby={`${baseId}-tab-${current.id}`}
        className={cn(stage, "col-span-6 col-start-7 min-h-[400px]")}
      >
        <AnimatePresence mode="wait" initial={false}>
          <m.div
            key={current.id}
            role="img"
            aria-label={current.alt}
            className="flex w-full justify-center"
            initial={reduce ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0, transition: { y: settle, opacity: enter } }}
            exit={
              reduce
                ? { opacity: 0, transition: { duration: 0 } }
                : { opacity: 0, transition: exit }
            }
          >
            <Figure />
          </m.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

/** Phones: the same four, one under another, each with its picture. */
function ExtrasList() {
  return (
    <ul className="mt-10 flex flex-col gap-12">
      {copy.items.map((item) => {
        const Figure = FIGURES[item.id];
        return (
          <li key={item.id}>
            <h3 className="text-[22px] leading-7 font-semibold tracking-[-0.01em]">{item.title}</h3>
            <p className="mt-1.5 text-[15px] leading-[22px] text-pretty text-muted-foreground">
              {item.body}
            </p>
            <div role="img" aria-label={item.alt} className={cn(stage, "mt-5")}>
              <Figure />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** What else the app does, as four small pictures of its own screens. */
export function Extras() {
  // One layout at a time: the pictures share moving parts, so they are never mounted twice.
  const wide = useMediaQuery("(min-width: 768px)");
  return (
    <Section aria-labelledby={TITLE_ID}>
      <Container>
        <SectionHeading id={TITLE_ID} title={copy.title} lead={copy.lead} />
        {wide ? <ExtrasTabs /> : <ExtrasList />}
      </Container>
    </Section>
  );
}
