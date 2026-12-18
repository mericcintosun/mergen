/**
 * Pay: a number, a lookup, an amount and one Review button. The Review
 * button is the tray's shared element: on wide screens the confirm tray grows
 * out of it and shrinks back into it.
 */
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { m } from "motion/react";
import { Button } from "@/components/ui/button";
import { CountryButton, CountryPicker, Keypad, NumberDisplay } from "@/components/brand";
import { callingCode } from "@/lib/format";
import { morph } from "@/lib/motion";
import { useIsDesktop } from "@/lib/use-media-query";
import { canReview } from "@/state/machine";
import { countryName } from "@/state/phone";
import { useMergen } from "@/state/store";
import { Label, primaryClass } from "@/features/shared/parts";
import { LookupLine, NUMBER_LINE_ID } from "./lookup-line";
import { PaymentDetails } from "./payment-details";

export const TRAY_LAYOUT_ID = "pay-tray";

export default function PayScreen() {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const isDesktop = useIsDesktop();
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

      <section className="flex flex-col gap-3 rounded-[20px] bg-card px-5 pt-4 pb-3 shadow-card">
        <div className="flex items-baseline justify-between gap-3">
          <Label>{t("pay.to")}</Label>
          {pay.prefill === "sample" && (
            <span className="truncate text-[13px] leading-[18px] text-muted-foreground">
              {t("pay.prefilled")}
            </span>
          )}
        </div>
        <NumberDisplay
          country={pay.country}
          national={pay.national}
          placeholder={t("pay.placeholder")}
          // A quiet check once the number is complete (a check of it has started).
          valid={
            pay.lookup.status !== "incomplete" &&
            !(pay.lookup.status === "done" && pay.lookup.result.status === "invalid")
          }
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

      <PaymentDetails />

      {trayOpen ? (
        <div aria-hidden className="h-12" />
      ) : isDesktop ? (
        <m.div layoutId={TRAY_LAYOUT_ID} transition={morph} style={{ borderRadius: 12 }}>
          {review}
        </m.div>
      ) : (
        review
      )}
    </div>
  );
}
