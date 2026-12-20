import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import {
  animate,
  m,
  useMotionValue,
  useReducedMotion,
  useTransform,
  type AnimationPlaybackControls,
  type MotionValue,
  type Transition,
} from "motion/react";
import { pathEase, snap } from "@/lib/motion";
import { cn } from "@/lib/utils";

export type LinkArcState = "idle" | "linking" | "linked" | "missing" | "cut";

export interface LinkArcProps {
  /** The number side (the clay chip). */
  fromRef: RefObject<HTMLElement | null>;
  /** The wallet side (the pine chip or the wallet slot). */
  toRef: RefObject<HTMLElement | null>;
  state: LinkArcState;
  /** Which way the bead travels. Claiming plays wallet -> number. */
  direction?: "number-to-wallet" | "wallet-to-number";
  /** The bead has reached the far end (about 0.8 s in): the moment to turn that end on. */
  onArrive?: () => void;
  onDone?: () => void;
  /** Fixed apex height in px. By default it is 28% of the distance, enough to clear the chips. */
  lift?: number;
  className?: string;
}

type Pt = { x: number; y: number };
type Curve = { a: Pt; b: Pt; c: Pt };
/** The arc as drawn, and whether each end stops on a chip's edge or runs to a dot's centre. */
type Geometry = Curve & { aOnEdge: boolean; bOnEdge: boolean };
/** An anchor's rounded box in the overlay's coordinates: centre, half sizes, corner radius. */
type Shape = { x: number; y: number; hw: number; hh: number; r: number };

/** Anchors up to this size are dots: the arc runs to their centre. Larger ones are chips. */
const DOT_MAX = 16;

/** Quadratic Bezier point. */
function qPoint(g: Curve, t: number): Pt {
  const u = 1 - t;
  return {
    x: u * u * g.a.x + 2 * u * t * g.c.x + t * t * g.b.x,
    y: u * u * g.a.y + 2 * u * t * g.c.y + t * t * g.b.y,
  };
}

function lerp(p: Pt, q: Pt, t: number): Pt {
  return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
}

/** The stretch of the curve between t0 and t1, as a quadratic curve of its own. */
function slice(g: Curve, t0: number, t1: number): Curve {
  return {
    a: qPoint(g, t0),
    b: qPoint(g, t1),
    c: lerp(lerp(g.a, g.c, t0), lerp(g.c, g.b, t0), t1),
  };
}

/**
 * The anchor's box. The size comes from layout (offsetWidth), so a chip that
 * is mid-way through a scale animation still measures at rest.
 */
function shapeIn(el: HTMLElement, box: DOMRect): Shape {
  const r = el.getBoundingClientRect();
  const hw = el.offsetWidth / 2;
  const hh = el.offsetHeight / 2;
  const radius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
  return {
    x: r.left - box.left + r.width / 2,
    y: r.top - box.top + r.height / 2,
    hw,
    hh,
    r: Math.min(radius, hw, hh),
  };
}

function isDot(s: Shape): boolean {
  return s.hw * 2 <= DOT_MAX && s.hh * 2 <= DOT_MAX;
}

/** True when the point is inside the rounded box. */
function inside(s: Shape, p: Pt): boolean {
  const dx = Math.abs(p.x - s.x);
  const dy = Math.abs(p.y - s.y);
  if (dx > s.hw || dy > s.hh) return false;
  const ex = dx - (s.hw - s.r);
  const ey = dy - (s.hh - s.r);
  if (ex <= 0 || ey <= 0) return true;
  return ex * ex + ey * ey <= s.r * s.r;
}

/**
 * How far along the curve (0 to 0.5, measured from the chip's own end) the
 * curve crosses the chip's edge. 0 when the anchor is a dot, or when the curve
 * never leaves the chip in its first half.
 */
function edgeT(g: Curve, s: Shape, fromStart: boolean): number {
  if (isDot(s)) return 0;
  const at = (t: number) => qPoint(g, fromStart ? t : 1 - t);
  const STEPS = 40;
  let lo = 0;
  let hi = -1;
  for (let i = 1; i <= STEPS; i++) {
    const t = (i / STEPS) * 0.5;
    if (!inside(s, at(t))) {
      hi = t;
      break;
    }
    lo = t;
  }
  if (hi < 0) return 0;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    if (inside(s, at(mid))) lo = mid;
    else hi = mid;
  }
  return hi;
}

/** Split the arc at t = 0.5 (de Casteljau): two quadratic halves meeting at the apex. */
function halves(g: Curve): { first: string; second: string } {
  const p01 = { x: (g.a.x + g.c.x) / 2, y: (g.a.y + g.c.y) / 2 };
  const p12 = { x: (g.c.x + g.b.x) / 2, y: (g.c.y + g.b.y) / 2 };
  const mid = { x: (p01.x + p12.x) / 2, y: (p01.y + p12.y) / 2 };
  return {
    first: `M ${g.a.x} ${g.a.y} Q ${p01.x} ${p01.y} ${mid.x} ${mid.y}`,
    // drawn from B back to the apex, so shrinking its length retracts it towards B
    second: `M ${g.b.x} ${g.b.y} Q ${p12.x} ${p12.y} ${mid.x} ${mid.y}`,
  };
}

function sameGeometry(p: Geometry, q: Geometry): boolean {
  const near = (m: Pt, n: Pt) => Math.abs(m.x - n.x) < 0.05 && Math.abs(m.y - n.y) < 0.05;
  return near(p.a, q.a) && near(p.b, q.b) && near(p.c, q.c);
}

/**
 * The signature "number to wallet" animation (about 1.1 s, once per
 * successful lookup or claim). An SVG overlay on the positioned parent
 * measures both anchors, draws a hairline arc, and a clay bead rides it,
 * turning pine at the wallet. Afterwards the arc rests at 15% as a connector.
 *
 * - missing: the bead stops at the apex, springs back, the arc fades dashed.
 * - cut: the connector splits at the apex; both halves drop 4px and fade.
 * - reduced motion: no lift, travel or draw; the arc appears drawn at 30%.
 *
 * The bead never turns digits into dots: that picture is reserved for a
 * lookup that really took the blind path, which screens decide.
 *
 * Where it ends: on a chip (any anchor larger than a 16 px dot) the arc and
 * the bead stop at the chip's edge, so they never cover its text. On a dot
 * anchor they run to the dot's centre.
 *
 * The parent must be position: relative. Put the chips after this element
 * (or give them position: relative) so they sit on top of the overlay; the
 * bead rides above them (z-20).
 */
export function LinkArc({
  fromRef,
  toRef,
  state,
  direction = "number-to-wallet",
  onArrive,
  onDone,
  lift: liftProp,
  className,
}: LinkArcProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [geo, setGeo] = useState<Geometry | null>(null);
  const reduce = useReducedMotion();
  const doneRef = useRef(onDone);
  const arriveRef = useRef(onArrive);
  useEffect(() => {
    doneRef.current = onDone;
    arriveRef.current = onArrive;
  });

  // Measure both anchors relative to the overlay's parent.
  useLayoutEffect(() => {
    const svg = svgRef.current;
    const box = svg?.parentElement;
    if (!svg || !box) return;
    const measure = () => {
      const from = fromRef.current;
      const to = toRef.current;
      if (!from || !to) {
        setGeo(null);
        return;
      }
      const rect = box.getBoundingClientRect();
      const fromShape = shapeIn(from, rect);
      const toShape = shapeIn(to, rect);
      const a = { x: fromShape.x, y: fromShape.y };
      const b = { x: toShape.x, y: toShape.y };
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      // 28% of the distance, but always high enough for the apex to clear the chips.
      const chipHeight = Math.max(from.offsetHeight, to.offsetHeight);
      const lift = liftProp ?? Math.max(0.28 * dist, chipHeight + 36);
      // Mostly side by side: bulge upwards. Mostly stacked: bulge to the right.
      const c =
        Math.abs(dx) >= Math.abs(dy) * 0.6
          ? { x: (a.x + b.x) / 2, y: Math.min(a.y, b.y) - lift }
          : { x: Math.max(a.x, b.x) + lift, y: (a.y + b.y) / 2 };
      // The curve is laid out centre to centre, then cut where it crosses each
      // chip's edge, so neither the line nor the bead ever sits on a chip's text.
      const full = { a, b, c };
      const t0 = edgeT(full, fromShape, true);
      const t1 = 1 - edgeT(full, toShape, false);
      const cut = slice(full, t0, t1);
      const next: Geometry = { ...cut, aOnEdge: t0 > 0, bOnEdge: t1 < 1 };
      setGeo((prev) => (prev && sameGeometry(prev, next) ? prev : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    if (fromRef.current) ro.observe(fromRef.current);
    if (toRef.current) ro.observe(toRef.current);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [fromRef, toRef, state, liftProp]);

  // Travel geometry follows the direction.
  const travel: Geometry | null = geo
    ? direction === "number-to-wallet"
      ? geo
      : { a: geo.b, b: geo.a, c: geo.c, aOnEdge: geo.bOnEdge, bOnEdge: geo.aOnEdge }
    : null;

  const draw = useMotionValue(0);
  const arcOpacity = useMotionValue(0);
  const dashedOpacity = useMotionValue(0);
  const endDot = useMotionValue(0);
  const t = useMotionValue(0);
  const beadOpacity = useMotionValue(0);
  const beadScale = useMotionValue(1);
  const beadMix = useMotionValue(0);
  const halfOpacity = useMotionValue(0);
  const halfLength = useMotionValue(1);
  const halfDrop = useMotionValue(0);

  const travelRef = useRef(travel);
  travelRef.current = travel;

  useEffect(() => {
    const controls: AnimationPlaybackControls[] = [];
    const timers: number[] = [];
    const run = (mv: MotionValue<number>, to: number, opts: Transition = {}) => {
      controls.push(animate(mv, to, opts));
    };
    const at = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, ms));
    const done = (ms: number) => at(ms, () => doneRef.current?.());

    const g = travelRef.current;
    const startEl = direction === "number-to-wallet" ? fromRef.current : toRef.current;
    const endEl = direction === "number-to-wallet" ? toRef.current : fromRef.current;

    // reset transient values
    beadOpacity.set(0);
    dashedOpacity.set(0);
    halfOpacity.set(0);

    switch (state) {
      case "idle":
        draw.set(0);
        arcOpacity.set(0);
        endDot.set(0);
        break;

      case "linked":
        draw.set(1);
        endDot.set(1);
        run(arcOpacity, 0.15, { duration: 0.18 });
        break;

      case "linking":
        if (reduce || !g) {
          draw.set(1);
          endDot.set(1);
          arcOpacity.set(0);
          run(arcOpacity, 0.3, { duration: 0.15 });
          at(0, () => arriveRef.current?.());
          done(150);
          break;
        }
        draw.set(0);
        arcOpacity.set(0);
        endDot.set(0);
        t.set(0);
        beadMix.set(0);
        beadScale.set(1);
        // 0-180 ms: pick up
        if (startEl) {
          controls.push(
            animate(startEl, { scale: 1.04 }, { type: "spring", visualDuration: 0.15, bounce: 0 }),
          );
          at(800, () => {
            controls.push(animate(startEl, { scale: 1 }, snap));
          });
        }
        // 120-520 ms: draw
        run(arcOpacity, 0.35, { duration: 0.1, delay: 0.12 });
        run(draw, 1, { duration: 0.4, delay: 0.12, ease: pathEase });
        run(endDot, 1, { duration: 0.15, delay: 0.4 });
        // 200-800 ms: travel, colour turns past the apex
        run(beadOpacity, 1, { duration: 0.08, delay: 0.2 });
        run(t, 1, { duration: 0.6, delay: 0.2, ease: pathEase });
        run(beadMix, 1, { duration: 0.2, delay: 0.45 });
        // 800-1000 ms: become the wallet
        at(800, () => {
          arriveRef.current?.();
          run(beadScale, 0.4, { duration: 0.15 });
          run(beadOpacity, 0, { duration: 0.15 });
          if (endEl) {
            controls.push(
              animate(
                endEl,
                { scale: [0.94, 1] },
                { type: "spring", visualDuration: 0.28, bounce: 0.3 },
              ),
            );
          }
        });
        // 1000-1100 ms: settle as a connector
        // (scheduled with a timer: a second animate() on the same value would cancel the first)
        at(1000, () => run(arcOpacity, 0.15, { duration: 0.1 }));
        done(1100);
        break;

      case "missing":
        endDot.set(0);
        if (reduce || !g) {
          draw.set(0);
          arcOpacity.set(0);
          dashedOpacity.set(0.3);
          run(dashedOpacity, 0, { duration: 0.2, delay: 0.3 });
          done(500);
          break;
        }
        draw.set(0);
        arcOpacity.set(0);
        t.set(0);
        beadMix.set(0);
        beadScale.set(1);
        run(arcOpacity, 0.35, { duration: 0.1 });
        run(draw, 0.5, { duration: 0.3, ease: pathEase });
        run(beadOpacity, 1, { duration: 0.08, delay: 0.05 });
        run(t, 0.5, { duration: 0.35, delay: 0.05, ease: pathEase });
        // hold 80 ms at the apex, then spring back
        at(480, () => {
          run(t, 0, snap);
          arcOpacity.set(0);
          dashedOpacity.set(0.35);
          run(dashedOpacity, 0, { duration: 0.2, delay: 0.08 });
        });
        at(760, () => run(beadOpacity, 0, { duration: 0.12 }));
        done(900);
        break;

      case "cut":
        endDot.set(0);
        arcOpacity.set(0);
        if (reduce || !g) {
          halfLength.set(1);
          halfDrop.set(0);
          halfOpacity.set(0.15);
          run(halfOpacity, 0, { duration: 0.15 });
          done(150);
          break;
        }
        halfLength.set(1);
        halfDrop.set(0);
        halfOpacity.set(0.3);
        run(halfLength, 0.7, { duration: 0.28, ease: pathEase });
        run(halfDrop, 4, { duration: 0.28, ease: pathEase });
        run(halfOpacity, 0, { duration: 0.28 });
        done(300);
        break;
    }

    return () => {
      controls.forEach((c) => c.stop());
      timers.forEach((id) => window.clearTimeout(id));
    };
    // Geometry changes (resize) must not restart the sequence, so only the
    // state, the motion preference and the direction are dependencies. The rule
    // also asks for the eleven motion values, which are the same objects for as
    // long as the component lives, and for the two anchor refs. Those are read
    // once, when a sequence starts, and another ref object must not replay it.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- deliberate, see the lines above
  }, [state, reduce, direction]);

  const beadX = useTransform(t, (v) => (travel ? qPoint(travel, v).x : 0));
  const beadY = useTransform(t, (v) => (travel ? qPoint(travel, v).y : 0));
  const clayOpacity = useTransform(beadMix, (v) => 1 - v);
  const startIsNumber = direction === "number-to-wallet";

  const d = geo ? `M ${geo.a.x} ${geo.a.y} Q ${geo.c.x} ${geo.c.y} ${geo.b.x} ${geo.b.y}` : "";
  const split = geo ? halves(geo) : null;
  const dashed = travel ? halves(travel).first : "";
  // The small end dot marks a thread that ends in the open. A chip is its own end.
  const dot = travel && !travel.bOnEdge ? travel.b : null;

  return (
    <div
      aria-hidden
      data-slot="link-arc"
      data-state={state}
      className={cn("pointer-events-none absolute inset-0 overflow-visible", className)}
    >
      <svg ref={svgRef} className="absolute inset-0 size-full overflow-visible" fill="none">
        {geo && (
          <>
            <m.path
              d={d}
              stroke="var(--foreground)"
              strokeWidth={1.5}
              strokeLinecap="round"
              style={{ pathLength: draw, opacity: arcOpacity }}
            />
            <m.path
              d={dashed}
              stroke="var(--foreground)"
              strokeWidth={1.5}
              strokeLinecap="round"
              strokeDasharray="3 4"
              style={{ opacity: dashedOpacity }}
            />
            {split && (
              <m.g style={{ opacity: halfOpacity, y: halfDrop }}>
                <m.path
                  d={split.first}
                  stroke="var(--foreground)"
                  strokeWidth={1.5}
                  strokeLinecap="round"
                  style={{ pathLength: halfLength }}
                />
                <m.path
                  d={split.second}
                  stroke="var(--foreground)"
                  strokeWidth={1.5}
                  strokeLinecap="round"
                  style={{ pathLength: halfLength }}
                />
              </m.g>
            )}
            {dot && (
              <m.circle
                cx={dot.x}
                cy={dot.y}
                r={2}
                fill="var(--foreground)"
                style={{ opacity: endDot }}
              />
            )}
          </>
        )}
      </svg>
      {travel && (
        <m.span
          className="absolute top-0 left-0 z-20 -mt-1.5 -ml-1.5 size-3 rounded-full ring-[3px] ring-card"
          style={{ x: beadX, y: beadY, opacity: beadOpacity, scale: beadScale }}
        >
          <m.span
            className={cn(
              "absolute inset-0 rounded-full",
              startIsNumber ? "bg-number" : "bg-wallet",
            )}
            style={{ opacity: clayOpacity }}
          />
          <m.span
            className={cn(
              "absolute inset-0 rounded-full",
              startIsNumber ? "bg-wallet" : "bg-number",
            )}
            style={{ opacity: beadMix }}
          />
        </m.span>
      )}
    </div>
  );
}
