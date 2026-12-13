/**
 * The line under the number. While the number is being typed it says how the
 * entry stands: nothing for an empty field, a quiet "Keep typing." while digits
 * are missing, and an error only when no further digit can help (too many
 * digits, not a number of that country). Once the number is complete it shows
 * what the check found: a linked number plays the "number to wallet" arc once;
 * nothing linked springs back to an empty slot.
 * Nothing is sent from here: the line only reads. No address is shown.
 */
import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AnimatePresence, m } from "motion/react";
import { CircleAlert } from "lucide-react";
import { LinkArc, Spinner, WalletChip, type LinkArcState } from "@/components/mergen";
import { enter, exit } from "@/lib/motion";
import { cn } from "@/lib/utils";
import type { Lookup } from "@/state/machine";
import { checkEntry, countryInSentence, type CountryCode } from "@/state/phone";
import { EmptySlot, PhoneDot } from "../parts";
import { clockText, useNow } from "../shared";

/**
 * The id of the line. The Review button points here with aria-describedby, so
 * a screen reader hears why it is not ready ("Too many digits for …").
 */
export const NUMBER_LINE_ID = "pay-number-line";

const swap = {
  initial: { opacity: 0, y: 4 },
  animate: { opacity: 1, y: 0, transition: enter },
  exit: { opacity: 0, transition: exit },
};

function FoundRow() {
  const { t } = useTranslation();
  const phoneRef = useRef<HTMLSpanElement>(null);
  const walletRef = useRef<HTMLSpanElement>(null);
  const [arc, setArc] = useState<LinkArcState>("linking");
  return (
    <div className="relative flex items-center justify-between gap-3 pt-6 pb-1">
      <LinkArc
        fromRef={phoneRef}
        toRef={walletRef}
        state={arc}
        lift={24}
        onDone={() => setArc("linked")}
      />
      <PhoneDot ref={phoneRef} />
      <WalletChip ref={walletRef} label={t("pay.linked")} showCheck={arc === "linked"} />
    </div>
  );
}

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
        lift={24}
        onDone={() => setArc("idle")}
      />
      <PhoneDot ref={phoneRef} />
      <p className="min-w-0 flex-1 text-[14px] leading-5 text-pretty text-foreground">{text}</p>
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
        body = <FoundRow />;
        break;
      case "none":
        body = <MissingRow text={t("pay.lookup.none")} />;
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
            {t("pay.lookup.unavailable")}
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
