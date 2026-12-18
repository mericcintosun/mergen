/**
 * The wallet is open, and nothing on this device says which number leads to it: it was made on
 * another one, or the browser has cleared what it kept. The person types their number once. It
 * counts only when Stellar says that it leads to this wallet.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { DEMO_RANGE } from "@mergenpay/core";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/brand";
import { formatPhone } from "@/lib/format";
import { DEFAULT_COUNTRY, entryToE164, parsePasted } from "@/state/phone";
import { useMergen } from "@/state/store";
import { Label, primaryClass, quietClass } from "../shared/parts";

/** The number in what was typed, in full form, or null. */
function numberIn(text: string): string | null {
  const typed = parsePasted(text, DEFAULT_COUNTRY);
  return typed && entryToE164(typed.country, typed.national);
}

/** What every made-up number of this demo begins with: "+44 7700 900 ". */
const BEGINNING = formatPhone(DEMO_RANGE.first).slice(0, -3).replace(/\s/g, " ");

export function WhichNumber() {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const [edited, setEdited] = useState<string | null>(null);
  /** The text that was checked. What came of it is shown until something else is typed. */
  const [checked, setChecked] = useState<string | null>(null);
  // Where people can use a number of their own, the field starts empty and the browser fills it.
  const typed = edited ?? (state.ownNumbers ? "" : BEGINNING);
  const { mine } = state;
  if (mine.kind !== "recall") return null;
  const { checking } = mine;
  const number = numberIn(typed);
  const problem = typed !== checked ? null : number ? mine.error : "invalid";

  return (
    <form
      className="mx-auto flex w-full max-w-[440px] flex-col gap-7"
      onSubmit={(e) => {
        e.preventDefault();
        setChecked(typed);
        if (number) actions.recallNumber(number);
      }}
    >
      <div className="flex flex-col gap-2">
        <h1 className="text-[30px] leading-9 font-semibold tracking-[-0.018em] text-balance">
          {t("recall.title")}
        </h1>
        <p className="text-[17px] leading-6 text-pretty text-muted-foreground">
          {t("recall.body")}
        </p>
      </div>
      <div className="flex flex-col gap-2 rounded-[20px] bg-card px-5 pt-4 pb-5 shadow-card">
        <label htmlFor="own-number">
          <Label>{t("recall.label")}</Label>
        </label>
        <Input
          id="own-number"
          type="tel"
          autoComplete="tel"
          autoFocus
          value={typed}
          readOnly={checking}
          aria-invalid={problem !== null}
          aria-describedby="own-number-line"
          onChange={(e) => setEdited(e.target.value)}
          // The caret goes behind the beginning that is there, and a whole number takes its place.
          onFocus={(e) => {
            if (edited === null) e.target.setSelectionRange(typed.length, typed.length);
          }}
          onPaste={(e) => {
            const whole = numberIn(e.clipboardData.getData("text"));
            if (!whole) return;
            e.preventDefault();
            setEdited(formatPhone(whole));
          }}
          className="h-12 rounded-xl font-mono text-[22px] nums md:text-[22px]"
        />
        <p
          id="own-number-line"
          role="alert"
          className="min-h-5 text-[14px] leading-5 text-pretty text-destructive"
        >
          {problem && t(`recall.errors.${problem}`)}
        </p>
      </div>
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <Button type="submit" className={primaryClass} disabled={checking}>
            {checking && <Spinner className="size-4" />}
            {t(checking ? "recall.checking" : "recall.action")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            className={quietClass}
            disabled={checking}
            onClick={() => actions.start("passkey")}
          >
            {t("recall.skip")}
          </Button>
        </div>
        <p className="text-center text-[13px] leading-[18px] text-muted-foreground">
          {t("recall.skipHint")}
        </p>
      </div>
    </form>
  );
}
