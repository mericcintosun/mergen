/**
 * A still drawing for each of the three examples, made of the product's own parts. Clay is a phone
 * number and pine is a wallet. One is a page of a small account book: one payment on three days.
 * In the other two a thread leads from one thing to the next: from the money that came to a number
 * to a shop's QR code, and from a company's wallet to the people on its list.
 *
 * Drawings, not recordings. The words beside each one say what it shows, so a screen reader skips
 * it.
 */
import type { ReactNode } from "react";
import { Ban, Check } from "lucide-react";
import { NumberChip } from "@/components/brand";
import { useSite } from "@/i18n";
import { DEMO_AMOUNT, DEMO_NUMBER } from "@/lib/demo";
import { cn } from "@/lib/utils";
import { IndexCard, panel } from "@/pages/figure-kit";
import { formatMoney } from "@/state/money";

const card = "bg-card shadow-lift";
const chip = "h-6 px-2 text-[12px] @min-[286px]:h-7 @min-[286px]:px-2.5 @min-[286px]:text-[13px]";

/** The panel. What is in it has a few sizes, by the room it has and not by the screen's width. */
function Frame({ children }: { children: ReactNode }) {
  const { label } = useSite().landing.pictures.figure;
  return (
    <div aria-hidden className={cn(panel, "flex h-60 min-w-0 flex-col p-4 sm:p-6")}>
      <p className="text-xs leading-4 font-medium text-muted-foreground">{label}</p>
      <div className="@container flex-1">
        <div className="flex h-full items-center justify-center">{children}</div>
      </div>
    </div>
  );
}

/** Lines that keep their weight at every size. `box` is the size they are drawn in. */
function Threads({
  box,
  paths,
  className,
}: {
  box: string;
  paths: readonly string[];
  className: string;
}) {
  return (
    <svg
      viewBox={box}
      preserveAspectRatio="none"
      fill="none"
      className={cn("shrink-0 stroke-foreground/45", className)}
    >
      {paths.map((d) => (
        <path
          key={d}
          d={d}
          strokeWidth={2}
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  );
}

/** A wallet, as the site draws it everywhere: pine, with a light square inside. */
function WalletMark({ className }: { className: string }) {
  return (
    <span className={cn("grid shrink-0 place-items-center bg-wallet", className)}>
      <span className="size-1/3 rounded-[30%] bg-wallet-tint" />
    </span>
  );
}

const SIDE = 17;
const CORNER = 5;
const corners = [
  { left: 0, top: 0 },
  { left: SIDE - CORNER, top: 0 },
  { left: 0, top: SIDE - CORNER },
];

/** Small squares that look like a QR code and are none: there is nothing in it to read. */
const squares = Array.from({ length: SIDE * SIDE }, (_, i) => ({
  x: i % SIDE,
  y: Math.floor(i / SIDE),
})).filter(
  ({ x, y }) =>
    // One in two, scattered: the top bit of a number that jumps about.
    Math.imul((x + 3) * 7919 + (y + 5) * 104_729, 1_103_515_245) < 0 &&
    !corners.some(
      ({ left, top }) => x >= left - 1 && x <= left + CORNER && y >= top - 1 && y <= top + CORNER,
    ),
);

function ShopCode({ className }: { className: string }) {
  return (
    <svg viewBox={`0 0 ${SIDE} ${SIDE}`} fill="none" className={className}>
      {corners.map(({ left, top }) => (
        <g key={`${left} ${top}`}>
          <rect
            x={left + 0.5}
            y={top + 0.5}
            width={CORNER - 1}
            height={CORNER - 1}
            rx={1.1}
            className="stroke-foreground"
          />
          <rect
            x={left + 1.75}
            y={top + 1.75}
            width={1.5}
            height={1.5}
            rx={0.4}
            className="fill-foreground"
          />
        </g>
      ))}
      {squares.map(({ x, y }) => (
        <rect
          key={`${x} ${y}`}
          x={x + 0.06}
          y={y + 0.06}
          width={0.88}
          height={0.88}
          rx={0.22}
          className="fill-foreground"
        />
      ))}
    </svg>
  );
}

/** What the supplier is owed: the amount of the payment behind "View on Stellar". */
const INVOICE = 40;

/** One payment on three days: two people approve it, and in between the number moves. */
export function ApprovalsFigure() {
  const { partners, pictures } = useSite().landing;
  const copy = partners.approvals.figure;
  const days = [
    { day: copy.monday, what: copy.first, mark: <Approved /> },
    { day: copy.tuesday, what: copy.moved, mark: <NumberDot /> },
    { day: copy.wednesday, what: copy.second, mark: <Approved /> },
  ];
  return (
    <div aria-hidden className="relative flow-root">
      <p className="absolute top-0 right-6 flex h-[22px] items-center text-xs leading-4 font-medium text-muted-foreground">
        {pictures.figure.label}
      </p>
      <IndexCard tab={copy.title}>
        <div className="flex flex-wrap items-center justify-between gap-3 pb-5">
          <span className="font-mono text-[32px] leading-10 font-medium tracking-[-0.02em] nums">
            {formatMoney(INVOICE, "XLM")}
          </span>
          <NumberChip e164={DEMO_NUMBER} className="max-sm:text-[13px]" />
        </div>
        <ul>
          {days.map(({ day, what, mark }) => (
            <li
              key={day}
              className="flex gap-3 border-t border-border py-3.5 text-[15px] leading-[22px]"
            >
              <span className="flex h-[22px] w-4 shrink-0 items-center justify-center">{mark}</span>
              <span className="min-w-0 sm:flex sm:gap-3">
                <span className="block shrink-0 text-muted-foreground sm:w-24">{day}</span>
                <span className="block text-pretty">{what}</span>
              </span>
            </li>
          ))}
        </ul>
        <p className="flex gap-3 border-t border-border pt-3.5 text-[15px] leading-[22px] font-medium text-pretty">
          <Ban className="mt-[3px] size-4 shrink-0" strokeWidth={1.9} />
          {copy.stopped}
        </p>
      </IndexCard>
    </div>
  );
}

function Approved() {
  return <Check className="size-4 text-wallet" strokeWidth={2.4} />;
}

function NumberDot() {
  return <span className="size-2.5 rounded-full bg-number" />;
}

/** What came to a number goes on to a shop's QR code. */
export function ShopFigure() {
  return (
    <Frame>
      <div
        className={cn(card, "rounded-[20px] px-2.5 py-3.5 @min-[286px]:px-3.5 @min-[286px]:py-4")}
      >
        <p className="font-mono text-[22px] leading-7 font-medium tracking-[-0.02em] nums @min-[286px]:text-[26px] @min-[286px]:leading-8">
          {formatMoney(DEMO_AMOUNT, "USDC")}
        </p>
        <NumberChip e164={DEMO_NUMBER} className={cn("mt-2", chip)} />
      </div>
      <Threads
        box="0 0 80 48"
        paths={["M1 46 Q 40 -40 79 46"]}
        className="h-3 w-5 @min-[286px]:w-6 @min-[326px]:h-5 @min-[326px]:w-10 @min-[400px]:h-9 @min-[400px]:w-20"
      />
      <div
        className={cn(
          card,
          "rounded-[20px] p-2.5 @min-[286px]:p-3 @min-[326px]:p-3.5 @min-[400px]:p-4",
        )}
      >
        <ShopCode className="size-14 @min-[286px]:size-16 @min-[326px]:size-21 @min-[400px]:size-24" />
      </div>
    </Frame>
  );
}

/** Made-up numbers, like every number here. */
const TEAM = [DEMO_NUMBER, "+447700900348", "+447700900671"];
/** Where the middle of each line of the list is, from the top of the drawing. */
const LINES = [22, 78, 134];

/** One company wallet, and the people it pays: each a number that leads to a wallet. */
export function TeamFigure() {
  return (
    <Frame>
      <WalletMark className="size-10 rounded-xl shadow-lift @min-[286px]:size-12 @min-[326px]:size-16 @min-[326px]:rounded-2xl" />
      <Threads
        box="0 0 56 156"
        paths={LINES.map((y) => `M1 78 C 30 78 26 ${y} 55 ${y}`)}
        className="h-[156px] w-6 @min-[286px]:w-9 @min-[326px]:w-14"
      />
      <ul className="flex h-[156px] flex-col justify-between">
        {TEAM.map((number) => (
          <li
            key={number}
            className={cn(
              card,
              "flex h-11 items-center gap-2 rounded-full px-2 @min-[286px]:gap-3 @min-[286px]:pr-2.5",
            )}
          >
            <NumberChip e164={number} className={chip} />
            <WalletMark className="size-5 rounded-full @min-[286px]:size-6" />
          </li>
        ))}
      </ul>
    </Frame>
  );
}
