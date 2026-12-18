/** Small pieces of the payment tray. */
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Money, Payment } from "@/state/machine";
import { formatMoney } from "@/state/money";
import { NoteText } from "../../shared/parts";
import { useWalletName } from "../../wallets/use-names";

/** What the person typed. It is always dollars, whatever it is paid in. */
export const typed = (money: Money): string => formatMoney(money.dollars, "USDC");

export function Sentence({ children, strong = false }: { children: ReactNode; strong?: boolean }) {
  return (
    <p
      className={cn(
        "text-pretty",
        strong ? "text-[17px] leading-6 font-semibold" : "text-[15px] leading-[22px]",
      )}
    >
      {children}
    </p>
  );
}

/** The buttons of a step, the one that matters first. */
export function Buttons({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-1 pt-1">{children}</div>;
}

/** One amber line: something worth a second look before money moves. */
export function Caution({ children }: { children: ReactNode }) {
  return (
    <p className="flex gap-2.5 rounded-xl bg-caution-tint px-3.5 py-3 text-[14px] leading-5 text-pretty text-caution">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  );
}

/** The note that travels with this payment, under its own small label. */
export function TrayNote({ note }: { note: string }) {
  const { t } = useTranslation();
  return (
    <p className="flex flex-col gap-0.5 rounded-xl bg-muted/70 px-3.5 py-2.5">
      <span className="text-[13px] leading-[18px] font-medium text-muted-foreground">
        {t("note.label")}
      </span>
      <NoteText note={note} className="text-[15px] leading-[22px]" />
    </p>
  );
}

/** "From our test wallet." Their own goes by its name only. */
export function useFromLine(): (payment: Payment) => string {
  const { t } = useTranslation();
  const nameOf = useWalletName();
  return ({ from }) => {
    if (from.kind === "test") return t("tray.confirm.fromTest");
    if (from.kind === "passkey") return t("tray.confirm.fromPasskey");
    return t("tray.confirm.fromOwn", { wallet: nameOf(from) });
  };
}
