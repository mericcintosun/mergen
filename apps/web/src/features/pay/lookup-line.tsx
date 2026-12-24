/**
 * The line under the number. While the number is being typed it says how the
 * entry stands: nothing for an empty field, a quiet "Keep typing." while digits
 * are missing, and an error only when no further digit can help (too many
 * digits, not a number of that country). Once the number is complete it shows
 * what the check found: who has the number, as their three pictures, and whether that is
 * still the person it was the last time; nothing linked springs back to an empty slot.
 * Nothing is sent from here: the line only reads. No address is shown.
 */
import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AnimatePresence, m } from "motion/react";
import { CircleAlert, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LinkArc, Pictures, Spinner, type LinkArcState } from "@/components/brand";
import { enter, exit } from "@/lib/motion";
import { cn } from "@/lib/utils";
import {
  familiarity,
  isMine,
  isTurnedOff,
  loginBehind,
  type Lookup,
  type RecordInfo,
} from "@/state/machine";
import { checkEntry, countryInSentence, type CountryCode } from "@/state/phone";
import { useMergen } from "@/state/store";
import { EmptySlot, LoginLine, PhoneDot } from "@/features/shared/parts";
import { clockText, useNow } from "@/features/shared/clock";

/**
 * The id of the line. The Continue button points here with aria-describedby, so
 * a screen reader hears why it is not ready ("Too many digits for …").
 */
export const NUMBER_LINE_ID = "pay-number-line";

const swap = {
  initial: { opacity: 0, y: 4 },
  animate: { opacity: 1, y: 0, transition: enter },
  exit: { opacity: 0, transition: exit },
};

/** Who has the number: their three pictures, and what the payer can tell about them. */
function FoundRow({ record }: { record: RecordInfo }) {
  const { t } = useTranslation();
  const { state } = useMergen();
  const familiar = familiarity(state, record);
  const changed = familiar === "someone-else";
  const mine = isMine(state, record);
  const login = loginBehind(state, record);
  return (
    <div className="flex min-h-[66px] items-center justify-between gap-4 pt-3 pb-1.5">
      <p className="min-w-0">
        <span
          className={cn(
            "flex items-start gap-1.5 text-[15px] leading-5 font-medium text-pretty",
            changed && "text-caution",
          )}
        >
          {changed && <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
          {mine
            ? t("pictures.mine")
            : t(familiar === "first" ? "pictures.theirs" : `pay.familiar.${familiar}`)}
        </span>
        <span className="mt-0.5 block text-[13px] leading-[18px] text-pretty text-muted-foreground">
          {t(mine ? "pictures.mineSeen" : "pictures.theirsHint")}
        </span>
        {login && <LoginLine login={login} className="mt-1" />}
      </p>
      <Pictures mark={record.mark} />
    </div>
  );
}

/**
 * Nothing is linked: a thread sets out from the phone, finds no end and is gone. It rises over
 * the words, and passes behind them where they need two lines, so that it never strikes them out.
 */
function MissingRow({ text }: { text: string }) {
  const phoneRef = useRef<HTMLSpanElement>(null);
  const slotRef = useRef<HTMLSpanElement>(null);
  const [arc, setArc] = useState<LinkArcState>("missing");
  return (
    <div className="relative flex items-center gap-3 pt-6 pb-1">
      <LinkArc
        fromRef={phoneRef}
        toRef={slotRef}
        state={arc}
        lift={64}
        onDone={() => setArc("idle")}
      />
      <PhoneDot ref={phoneRef} />
      <p className="relative min-w-0 flex-1 bg-card text-[14px] leading-5 text-pretty text-foreground">
        {text}
      </p>
      <EmptySlot ref={slotRef} />
    </div>
  );
}

/**
 * One line of words. It sits on the bottom of its box, so a message that wraps
 * to a second line grows upwards and the card keeps its height.
 * tone "error": the destructive colour and a small icon, for a number that
 * cannot be right. Never used while more digits could still fix the entry.
 */
function Words({
  tone = "quiet",
  icon,
  children,
}: {
  tone?: "quiet" | "error";
  icon?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <p
      data-tone={tone}
      className={cn(
        "flex min-h-[60px] flex-col justify-end pb-2.5 text-[14px] leading-5",
        tone === "error" ? "text-destructive" : "text-muted-foreground",
      )}
    >
      <span className="flex items-start gap-2">
        {tone === "error" ? <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> : icon}
        <span className="min-w-0 text-pretty">{children}</span>
      </span>
    </p>
  );
}

export function LookupLine({
  lookup,
  country,
  national,
}: {
  lookup: Lookup;
  country: CountryCode;
  national: string;
}) {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const now = useNow(1000);
  const entry = useMemo(() => checkEntry(country, national).status, [country, national]);

  let key: string;
  let body: React.ReactNode;
  if (lookup.status === "incomplete") {
    key = entry === "long" || entry === "wrong" ? `${entry}-${country}` : entry;
    switch (entry) {
      case "short":
        body = <Words>{t("pay.check.short")}</Words>;
        break;
      case "long":
        body = (
          <Words tone="error">{t("pay.check.long", { country: countryInSentence(country) })}</Words>
        );
        break;
      case "wrong":
        body = (
          <Words tone="error">
            {t("pay.check.wrong", { country: countryInSentence(country) })}
          </Words>
        );
        break;
      case "nocountry":
        body = <Words tone="error">{t("pay.check.noCountry")}</Words>;
        break;
      default:
        // Empty, or complete with its check about to start: nothing to say.
        body = null;
    }
  } else if (lookup.status === "looking") {
    key = "looking";
    body = <Words icon={<Spinner className="mt-[3px] size-3.5" />}>{t("pay.looking")}</Words>;
  } else {
    const r = lookup.result;
    key = `${r.status}-${lookup.seq}`;
    switch (r.status) {
      case "found":
        body = <FoundRow record={r.record} />;
        break;
      case "none":
        // Their own number, which they have just turned off, was linked by somebody: by them.
        body = (
          <MissingRow
            text={t(
              isTurnedOff(state, lookup.e164) ? "tray.outcome.none.afterOff" : "pay.lookup.none",
            )}
          />
        );
        break;
      case "expired":
        body = <MissingRow text={t("pay.lookup.expired")} />;
        break;
      case "conflict":
        body = <MissingRow text={t("pay.lookup.conflict")} />;
        break;
      case "rate_limited":
        body = (
          <MissingRow
            text={t("pay.lookup.rateLimited", {
              remaining: lookup.retryUntil ? clockText(t, lookup.retryUntil, now) : "",
            })}
          />
        );
        break;
      case "unavailable":
        body = (
          <Words icon={<CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}>
            {t("pay.lookup.unavailable")}{" "}
            <Button
              variant="link"
              onClick={actions.retryLookup}
              className="-my-3 h-11 px-1 text-[14px] leading-5 underline"
            >
              {t("tray.failed.retry")}
            </Button>
          </Words>
        );
        break;
      case "invalid":
        body = <Words tone="error">{t("pay.invalid")}</Words>;
        break;
    }
  }

  return (
    <div id={NUMBER_LINE_ID} aria-live="polite" className="relative min-h-[66px]">
      <AnimatePresence mode="popLayout" initial={false}>
        <m.div key={key} {...swap}>
          {body}
        </m.div>
      </AnimatePresence>
    </div>
  );
}
