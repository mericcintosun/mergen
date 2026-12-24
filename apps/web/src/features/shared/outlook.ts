/** What will become of a payment that repeats, in a sentence: on its receipt and in Activity. */
import type { TFunction } from "i18next";
import type { Outlook } from "@/state/machine";
import { dayText } from "./clock";

export function outlookText(t: TFunction, note: NonNullable<Outlook["note"]>): string {
  return "day" in note
    ? t(`orders.outlook.${note.what}`, { date: dayText(note.day) })
    : t(`orders.outlook.${note.what}`);
}
