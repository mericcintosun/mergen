/**
 * Two phones and three pictures. The payer's phone and the owner's show the same three; when
 * somebody else gets the number the owner's side changes, the payer's phone sees it, and the
 * payment stops.
 *
 * The pictures are the app's own: the mark that Stellar draws for a person gives the same three
 * everywhere. The two marks below are made up for this drawing.
 */
import { useRef, useState, type ReactNode, type Ref } from "react";
import { AnimatePresence, m } from "motion/react";
import { picturesInWords } from "@mergenpay/core";
import { Ban } from "lucide-react";
import { DrawnCheck, LinkArc, NumberChip, Pictures, type LinkArcState } from "@/components/brand";
import { useLanguage, useSite } from "@/i18n";
import { DEMO_AMOUNT, DEMO_NUMBER } from "@/lib/demo";
import { textSwap } from "@/lib/motion";
import { useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";
import { Choice } from "@/pages/choice";
import { panel } from "@/pages/figure-kit";
import { formatMoney } from "@/state/money";

/** Fox, moon, lemon. */
const YOUR_MARK = 1_005_312;
/** Turtle, umbrella, cherry. */
const OTHER_MARK = 1_072_144;

type Holder = "you" | "other";

/** A phone, as a tall card with its owner's name on top. */
function Phone({
  name,
  children,
  ref,
}: {
  name: string;
  children: ReactNode;
  ref?: Ref<HTMLDivElement>;
}) {
  return (
    <div
      ref={ref}
      className="relative flex min-w-0 flex-col rounded-[28px] bg-card px-5 pt-4 pb-5 shadow-lift sm:px-6"
    >
      <AnimatePresence mode="popLayout" initial={false}>
        <m.p
          key={name}
          {...textSwap}
          className="text-[13px] leading-[18px] font-medium text-muted-foreground"
        >
          {name}
        </m.p>
      </AnimatePresence>
      {children}
    </div>
  );
}

/** What became of the payment, at the foot of each phone. */
function Outcome({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <div
      className={cn(
        "mt-5 flex h-11 items-center justify-center gap-2 rounded-xl text-[15px] font-medium transition-colors duration-300",
        ok ? "bg-wallet-tint text-wallet-ink" : "bg-muted text-foreground",
      )}
    >
      <AnimatePresence mode="popLayout" initial={false}>
        <m.span key={String(ok)} {...textSwap} className="flex items-center gap-2">
          {ok ? <DrawnCheck size={16} /> : <Ban aria-hidden className="size-4" strokeWidth={1.9} />}
          {children}
        </m.span>
      </AnimatePresence>
    </div>
  );
}

const rowLabel = "text-[13px] leading-[18px] text-muted-foreground";

export function PicturesFigure() {
  const copy = useSite().landing.pictures.figure;
  const language = useLanguage();
  const [holder, setHolder] = useState<Holder>("you");
  const [arc, setArc] = useState<LinkArcState>("linked");
  const same = holder === "you";
  const mark = same ? YOUR_MARK : OTHER_MARK;
  const money = formatMoney(DEMO_AMOUNT, "USDC");
  const from = useRef<HTMLSpanElement>(null);
  const to = useRef<HTMLSpanElement>(null);
  const sideBySide = useMediaQuery("(min-width: 640px)");

  const choose = (next: Holder) => {
    setHolder(next);
    setArc(next === "you" ? "linking" : "cut");
  };

  return (
    <div className={cn(panel, "p-4 sm:p-8")}>
      <p className="text-xs leading-4 font-medium text-muted-foreground">{copy.label}</p>
      <Choice<Holder>
        label={copy.question}
        options={[
          { id: "you", label: copy.you },
          { id: "other", label: copy.other },
        ]}
        value={holder}
        onChange={choose}
        stacked="max-sm:w-full max-sm:flex-col"
        className="mt-4"
      />

      <div className="relative mt-8 grid gap-12 sm:mt-10 sm:grid-cols-2 sm:gap-12 lg:gap-14">
        <LinkArc
          fromRef={from}
          toRef={to}
          state={arc}
          lift={sideBySide ? 34 : 28}
          onDone={() => setArc((state) => (state === "linking" ? "linked" : state))}
        />

        <Phone name={copy.payerPhone}>
          <p className="mt-4 font-mono text-[28px] leading-9 font-medium tracking-[-0.02em] nums">
            {money}
          </p>
          <div className="mt-2 flex items-center gap-2.5">
            <span className={rowLabel}>{copy.to}</span>
            <NumberChip e164={DEMO_NUMBER} className="h-7 px-2.5 text-[13px]" />
          </div>
          <dl className="mt-5 flex flex-col gap-2.5 border-t border-border pt-4">
            <div className="flex items-center justify-between gap-3">
              <dt className={rowLabel}>{copy.lastTime}</dt>
              <dd>
                <Pictures mark={YOUR_MARK} />
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className={rowLabel}>{copy.now}</dt>
              <dd>
                <Pictures mark={mark} />
              </dd>
            </div>
          </dl>
          <p
            aria-live="polite"
            className={cn(
              "mt-4 flex h-9 items-center rounded-lg px-3 text-[14px] leading-5 font-medium transition-colors duration-300",
              same ? "bg-transparent px-0 text-muted-foreground" : "bg-caution-tint text-caution",
            )}
          >
            {same ? copy.same : copy.different}
          </p>
          <Outcome ok={same}>{same ? copy.sent : copy.nothingSent}</Outcome>
          <span
            ref={from}
            aria-hidden
            className="absolute bottom-0 left-1/2 block size-0 sm:top-[78px] sm:right-0 sm:bottom-auto sm:left-auto"
          />
        </Phone>

        <Phone name={same ? copy.yourPhone : copy.otherPhone}>
          <div className="flex flex-1 flex-col items-center justify-center gap-5 py-7">
            <NumberChip e164={DEMO_NUMBER} />
            <div className="flex flex-col items-center gap-2.5">
              <Pictures mark={mark} size="lg" />
              {/* The pictures say this to a screen reader themselves. */}
              <p aria-hidden className="text-[13px] leading-[18px] text-muted-foreground">
                {picturesInWords(mark, language)}
              </p>
            </div>
          </div>
          <Outcome ok={same}>{same ? `${copy.received} ${money}` : copy.nothingArrived}</Outcome>
          <span
            ref={to}
            aria-hidden
            className="absolute top-2 left-1/2 block size-0 sm:top-[78px] sm:left-2"
          />
        </Phone>
      </div>
    </div>
  );
}
