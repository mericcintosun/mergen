/**
 * Pay: a number, a lookup, an amount and one Review button. The Review
 * button is the tray's shared element: on wide screens the confirm tray grows
 * out of it and shrinks back into it.
 */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { m } from "motion/react";
import { Button } from "@/components/ui/button";
import { CountryButton, CountryPicker, Keypad, NumberDisplay } from "@/components/brand";
import { callingCode } from "@/lib/format";
import { morph } from "@/lib/motion";
import { useIsDesktop } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";
import { canReview, payerOf } from "@/state/machine";
import { countryName } from "@/state/phone";
import { useMergen } from "@/state/store";
import { Label, primaryClass } from "@/features/shared/parts";
import { LookupLine, NUMBER_LINE_ID } from "./lookup-line";
import { PaymentDetails } from "./payment-details";

export const TRAY_LAYOUT_ID = "pay-tray";

/**
 * Whether the keys are on the screen. With a number that was filled in, or one that somebody has,
 * there is nothing left to type: the keys go, and the amount and "Continue" come into view. The
 * person can have them back for the number as it stands. A real keyboard works either way.
 */
function useKeys(): [shown: boolean, show: () => void] {
  const { pay } = useMergen().state;
  const { lookup } = pay;
  const entry = `${pay.country} ${pay.national}`;
  const [asked, setAsked] = useState<string | null>(null);
  const found = lookup.status === "done" && lookup.result.status === "found";
  return [!(pay.prefill || found) || asked === entry, () => setAsked(entry)];
}

export default function PayScreen() {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const isDesktop = useIsDesktop();
  const [keys, showKeys] = useKeys();
  const { pay } = state;
  const trayOpen = pay.tray.kind !== "closed";
  const reviewRef = useRef<HTMLButtonElement>(null);

  // When the tray closes, focus goes back to the button it grew out of.
  const wasOpen = useRef(trayOpen);
  useEffect(() => {
    if (wasOpen.current && !trayOpen) {
      const id = window.setTimeout(() => reviewRef.current?.focus({ preventScroll: true }), 0);
      wasOpen.current = trayOpen;
      return () => window.clearTimeout(id);
    }
    wasOpen.current = trayOpen;
  }, [trayOpen]);

  const review = (
    <Button
      ref={reviewRef}
      className={primaryClass}
      disabled={!canReview(state)}
      // The line under the number says why Review is not ready yet.
      aria-describedby={NUMBER_LINE_ID}
      onClick={actions.review}
    >
      {t("pay.review")}
    </Button>
  );

  return (
    <div className="flex flex-col gap-4">
      <h1 className="sr-only">{t("pay.title")}</h1>
      {/* The guide sends people here to be paid, and they find themselves paying. It goes before
          the keys come: with the first one typed they would move up under the finger. On the
          smallest phones the amount needs its room. */}
      {!keys && pay.prefill === "own" && payerOf(state).kind === "test" && (
        <p className="px-1 text-[15px] leading-[22px] text-pretty [@media(max-width:360px)_and_(max-height:600px)]:hidden">
          {t("pay.asPayer")}
        </p>
      )}

      <section className="flex flex-col gap-3 rounded-[20px] bg-card px-5 pt-4 pb-3 shadow-card">
        <div className="flex items-baseline gap-3">
          <Label>{t("pay.to")}</Label>
          <span className="min-w-0 flex-1 text-[13px] leading-[18px] text-pretty text-muted-foreground">
            {pay.prefill && t(`pay.prefilled.${pay.prefill}`)}
          </span>
          {!keys && (
            <Button
              variant="ghost"
              aria-label={t("pay.changeNumber")}
              onClick={showKeys}
              className="-my-3 -mr-3 -ml-2 h-11 rounded-xl px-3 text-[14px] leading-5"
            >
              {t("pay.change")}
            </Button>
          )}
        </div>
        <NumberDisplay
          country={pay.country}
          national={pay.national}
          placeholder={t("pay.placeholder")}
          // A quiet check once somebody has the number. For one that nobody can be paid under it
          // would say the opposite of the line below.
          valid={pay.lookup.status === "done" && pay.lookup.result.status === "found"}
          onCountryClick={() => undefined}
          countrySlot={
            <CountryPicker
              value={pay.country}
              onChange={actions.setCountry}
              labels={{
                title: t("pay.country.title"),
                search: t("pay.country.search"),
                empty: t("pay.country.empty"),
                suggested: t("pay.country.suggested"),
                all: t("pay.country.all"),
                current: t("pay.country.current"),
              }}
              trigger={
                <CountryButton
                  country={pay.country}
                  aria-label={t("pay.country.label", {
                    country: countryName(pay.country),
                    code: callingCode(pay.country),
                  })}
                />
              }
            />
          }
        />
        <div className="border-t border-dashed border-border pt-1">
          <LookupLine lookup={pay.lookup} country={pay.country} national={pay.national} />
        </div>
      </section>

      {/* It stays on the page while it is folded: it is also what listens to a real keyboard. */}
      <div data-slot="keys" data-shown={keys} inert={!keys} className="pay-keys">
        <div>
          <Keypad
            onDigit={actions.keypadDigit}
            onBackspace={actions.backspace}
            onClear={actions.clear}
            onPaste={actions.paste}
            onPlus={() => actions.keypadDigit("+")}
            disabled={trayOpen}
            labels={{
              backspace: t("pay.keypad.backspace"),
              clear: t("pay.keypad.clearShort"),
              group: t("pay.keypad.group"),
            }}
          />
        </div>
      </div>

      <PaymentDetails />

      {trayOpen ? (
        <div aria-hidden className="h-12" />
      ) : isDesktop ? (
        <m.div layoutId={TRAY_LAYOUT_ID} transition={morph} style={{ borderRadius: 12 }}>
          {review}
        </m.div>
      ) : (
        // With nothing left to type it waits at the bottom edge: a small phone ends above it.
        <div className={cn(!keys && "edge-action z-10")}>{review}</div>
      )}
    </div>
  );
}
