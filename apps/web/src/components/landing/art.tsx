/**
 * Code-drawn fallbacks for the optional landing images. They use only the
 * brand parts (card stock, a clay number, a pine wallet, the ink arc), so the
 * page looks finished before any generated still exists. Decorative only.
 */
import { useRef } from "react";
import { m, useInView, useReducedMotion } from "motion/react";
import { pathEase } from "@/lib/motion";
import { cn } from "@/lib/utils";

const panel =
  "size-full overflow-hidden rounded-[28px] bg-secondary/80 shadow-[inset_0_0_0_1px_var(--border)]";

/** A number card whose digits are hidden, with the thread to a wallet. */
export function PrivacyArt({ className }: { className?: string }) {
  const groups = [4, 3, 3];
  let x = 214;
  const dots: number[] = [];
  groups.forEach((n) => {
    for (let i = 0; i < n; i++) {
      dots.push(x);
      x += 22;
    }
    x += 18;
  });

  return (
    <div aria-hidden className={cn(panel, className)}>
      <svg viewBox="0 0 600 600" className="size-full" fill="none">
        {/* the thread from the number to the wallet */}
        <path
          d="M156 222 Q 300 58 444 164"
          className="stroke-foreground"
          strokeOpacity={0.45}
          strokeWidth={2}
          strokeLinecap="round"
        />
        <rect x="420" y="140" width="48" height="48" rx="13" className="fill-wallet" />
        <rect x="436" y="156" width="16" height="16" rx="5" className="fill-wallet-tint" />

        <g style={{ filter: "drop-shadow(0 12px 22px rgb(23 24 26 / 0.12))" }}>
          <path
            d="M116 260 v-24 a12 12 0 0 1 12 -12 h56 a12 12 0 0 1 12 12 v24 z"
            className="fill-card"
          />
          <rect x="86" y="258" width="428" height="190" rx="26" className="fill-card" />
        </g>
        <text
          x="156"
          y="248"
          textAnchor="middle"
          className="fill-number-ink font-mono"
          fontSize="15"
          fontWeight={500}
        >
          +44
        </text>
        <g className="stroke-foreground" strokeOpacity={0.06}>
          <path d="M110 362 H490" />
          <path d="M110 392 H490" />
          <path d="M110 422 H490" />
        </g>
        <text
          x="114"
          y="330"
          className="fill-muted-foreground font-mono"
          fontSize="34"
          fontWeight={500}
        >
          +44
        </text>
        {dots.map((cx) => (
          <circle key={cx} cx={cx} cy={318} r={6.5} className="fill-foreground" fillOpacity={0.8} />
        ))}
        <circle cx="156" cy="222" r="9" className="fill-number" />
      </svg>
    </div>
  );
}

/** The mark, drawn large: a keypad of dots, a clay number, a pine wallet and the arc. */
export function ClosingArt({ className }: { className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const inView = useInView(ref, { amount: 0.5, once: true });
  const drawn = reduce || inView;

  // The mark's own proportions: an even keypad grid, 150 units apart.
  const grid: [number, number][] = [
    [480, 170],
    [330, 320],
    [480, 320],
    [630, 320],
    [480, 470],
    [630, 470],
  ];

  return (
    <div ref={ref} aria-hidden className={cn(panel, className)}>
      <svg viewBox="105 70 750 500" className="size-full" fill="none">
        <g className="fill-foreground" fillOpacity={0.16}>
          {grid.map(([cx, cy]) => (
            <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={9} />
          ))}
        </g>
        <m.path
          d="M330 470 C330 288 448 170 630 170"
          className="stroke-foreground"
          strokeWidth={3}
          strokeLinecap="round"
          initial={reduce ? false : { pathLength: 0 }}
          animate={{ pathLength: drawn ? 1 : 0 }}
          transition={{ duration: 0.6, ease: pathEase, delay: 0.15 }}
        />
        <circle cx="330" cy="470" r="30" className="fill-number" />
        <rect x="596" y="136" width="68" height="68" rx="18" className="fill-wallet" />
        <rect x="618" y="158" width="24" height="24" rx="7" className="fill-wallet-tint" />
      </svg>
    </div>
  );
}
