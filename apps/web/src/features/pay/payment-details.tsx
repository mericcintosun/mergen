/**
 * The part of Pay under the number pad: how much, which wallet pays (see source-tray.tsx),
 * and an optional note.
 *
 * The amount is always typed in dollars. A quiet line under it says the same in the money of
 * the person's country and, when it is paid in XLM, how much that is at the live rate.
 *
 * The note travels with the payment and anyone can read it, so the field says
 * so. It can never hold more than fits (the reducer cuts it, see state/note.ts)
 * and a counter shows only when the limit is near.
 */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AnimatePresence, m, useReducedMotion } from "motion/react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AmountStepper, CurrencyToggle, NoteField } from "@/components/brand";
import { enter, exit } from "@/lib/motion";
import { MAX_AMOUNT, MIN_AMOUNT, currenciesNow } from "@/state/machine";
import { MONEY_FORMAT, NOTE_BYTES, amountFor, formatLocal, formatMoney } from "@/state/money";
import { NOTE_NEAR_BYTES, noteRoomLeft } from "@/state/note";
import { useMergen } from "@/state/store";
import { useLocalCurrency } from "../shared/local-currency";
import { SourceControl } from "./source-tray";

/** The same amount in other money, for orientation: "about ₺257 · about 44.1 XLM". */
function useAbout(dollars: number): string {
  const { t } = useTranslation();
  const { state } = useMergen();
  const local = useLocalCurrency();
  const dollarsPer = state.rates?.dollarsPer;
  const xlm = state.pay.currency === "XLM" ? amountFor(dollars, "XLM", dollarsPer) : null;
  return [local && formatLocal(dollars, local, dollarsPer), xlm && formatMoney(xlm, "XLM")]
    .filter((money): money is string => Boolean(money))
    .map((money) => t("pay.amount.about", { money }))
    .join(" · ");
}

export function PaymentDetails() {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const reduce = useReducedMotion();
  const { pay } = state;
  const trayOpen = pay.tray.kind !== "closed";

  // The field is open because the person opened it, or because it holds a note.
  const [opened, setOpened] = useState(false);
  const noteShown = opened || pay.note !== "";

  // A review ends the "just opened" state: an empty field is a quiet button again afterwards.
  const [wasTrayOpen, setWasTrayOpen] = useState(trayOpen);
  if (wasTrayOpen !== trayOpen) {
    setWasTrayOpen(trayOpen);
    if (trayOpen) setOpened(false);
  }

  const noteRef = useRef<HTMLDivElement>(null);

  // After "Remove note" the keyboard focus lands on the button that brings the field back.
  const addRef = useRef<HTMLButtonElement>(null);
  const focusAdd = useRef(false);
  useEffect(() => {
    if (noteShown || !focusAdd.current) return;
    focusAdd.current = false;
    addRef.current?.focus({ preventScroll: true });
  }, [noteShown]);

  // Opening the field may push it, or the Review button under it, off the screen: bring both back.
  const revealNote = useRef(false);
  const reveal = (el: HTMLElement | null) => {
    if (!revealNote.current || !el) return;
    revealNote.current = false;
    el.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
  };

  /** They typed more than the most there can be, and the field took the most. */
  const [typedMore, setTypedMore] = useState(false);
  const tooMuch = typedMore && pay.amount === MAX_AMOUNT;

  const { currency } = pay;
  const other = currenciesNow(state).find((c) => c !== currency);
  const about = useAbout(pay.amount);

  const left = noteRoomLeft(pay.note, NOTE_BYTES);
  const counter =
    left === 0 ? t("note.full") : left <= NOTE_NEAR_BYTES ? t("note.left", { left }) : null;

  return (
    <div className="flex flex-col gap-1">
      <AmountStepper
        value={pay.amount}
        onChange={actions.setAmount}
        onTooMuch={setTypedMore}
        min={MIN_AMOUNT}
        max={MAX_AMOUNT}
        step={1}
        format={MONEY_FORMAT.USDC}
        label={t("pay.amount.label")}
        valueText={formatMoney(pay.amount, "USDC")}
        unit={
          other ? (
            <CurrencyToggle
              label={t(`pay.currency.${currency}`)}
              description={t(`pay.currency.change.${currency}`)}
              onToggle={() => {
                // How much that is in the other money is what they want to know now.
                setTypedMore(false);
                actions.setCurrency(other);
              }}
              disabled={trayOpen}
            />
          ) : (
            <span className="text-lg leading-[26px] font-medium text-muted-foreground">
              {t(`pay.currency.${currency}`)}
            </span>
          )
        }
        labels={{ increase: t("pay.amount.inc"), decrease: t("pay.amount.dec") }}
      />
      {/* Always there, so nothing moves when the rates arrive. In Plex Mono, like every amount:
          the text font draws the sign of the Turkish lira as that of the old one. */}
      <div className="min-h-5 text-center text-[12.5px] leading-5 text-muted-foreground">
        <p role="status" className="text-[14px] text-foreground">
          {tooMuch && t("pay.amount.most", { money: formatMoney(MAX_AMOUNT, "USDC") })}
        </p>
        {/* Whoever pays in XLM still wants to know how much that is. */}
        {(!tooMuch || currency === "XLM") && <p className="font-mono">{about}</p>}
      </div>

      {/* The name of the wallet is never cut to make room: the other button goes under it. */}
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-2">
        <SourceControl />
        {!noteShown && (
          <Button
            ref={addRef}
            type="button"
            variant="ghost"
            onClick={() => {
              revealNote.current = true;
              setOpened(true);
            }}
            className="-mr-2 -ml-3 h-11 gap-1.5 rounded-xl px-3 text-[14px] font-medium text-muted-foreground"
          >
            <Plus className="size-4" aria-hidden />
            {t("note.add")}
          </Button>
        )}
      </div>

      <AnimatePresence initial={false}>
        {noteShown && (
          <m.div
            key="note"
            initial={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
            animate={
              reduce
                ? { opacity: 1, transition: enter }
                : { height: "auto", opacity: 1, transition: enter }
            }
            exit={
              reduce
                ? { opacity: 0, transition: exit }
                : { height: 0, opacity: 0, transition: exit }
            }
            onAnimationComplete={() => reveal(noteRef.current)}
            ref={noteRef}
            // Clipped while it grows; the padding keeps the focus ring inside the clip.
            // The scroll margin leaves room for the Review button under the field. A button at the
            // bottom edge of the window has its room already (index.css).
            className="-mx-1 scroll-mb-24 overflow-hidden [html:has(.edge-action)_&]:scroll-mb-0"
          >
            <NoteField
              value={pay.note}
              onChange={actions.setNote}
              onRemove={() => {
                focusAdd.current = true;
                actions.setNote("");
                setOpened(false);
              }}
              counter={counter}
              full={left === 0}
              autoFocus={opened}
              labels={{
                label: t("note.label"),
                placeholder: t("note.placeholder"),
                helper: t("note.helper"),
                remove: t("note.remove"),
              }}
              className="px-1 pt-1 pb-2"
            />
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
