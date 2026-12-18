/**
 * A toast when money arrives. A toast is a background event only: the same
 * payment is also listed under "Received" on My number. Money that arrived before
 * somebody came back is only listed there: it is not news.
 */
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { formatMoney } from "@/state/money";
import { useMergen } from "@/state/store";

const NEWS_MS = 60_000;

export function useArrivalToast() {
  const { t } = useTranslation();
  const { state } = useMergen();
  const { lastArrivedId, items } = state.incoming;
  const shown = useRef<string | null>(null);

  useEffect(() => {
    if (!lastArrivedId || shown.current === lastArrivedId) return;
    shown.current = lastArrivedId;
    const item = items.find((p) => p.id === lastArrivedId);
    if (!item || Date.now() - Date.parse(item.at) > NEWS_MS) return;
    toast(t("number.arrived", { money: formatMoney(item.amount, item.currency) }));
  }, [lastArrivedId, items, t]);
}
