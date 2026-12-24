/**
 * Choosing one of the person's own wallets: the list, and every step around it. It is shown
 * inside a tray, in the app's own words, for paying, for linking a number and for moving one.
 * A wallet is named by the name its maker gave it and nothing else: its address is never
 * shown.
 *
 * Honesty rules kept here:
 * - "No wallet found" is said only after the search really ran and found none.
 * - While a wallet is asked for access the tray waits for its real answer;
 *   leaving drops a late answer (see leaveWalletAsk in state/effects/wallets.ts).
 */
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Check, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/brand";
import type { WalletPurpose } from "@/state/wallets/types";
import { useMergen } from "@/state/store";
import { primaryClass, quietClass } from "@/features/shared/parts";

/** Pine always means a wallet. */
function WalletDot() {
  return (
    <span
      aria-hidden
      className="grid size-9 shrink-0 place-items-center rounded-full bg-wallet-tint text-wallet-ink"
    >
      <Wallet className="size-4" strokeWidth={2} />
    </span>
  );
}

/** One wallet to choose. */
export function WalletRow({
  title,
  hint,
  end,
  current = false,
  onClick,
}: {
  title: string;
  hint?: string;
  end?: ReactNode;
  current?: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      aria-current={current ? "true" : undefined}
      onClick={onClick}
      className="h-auto min-h-[60px] w-full justify-start gap-3 rounded-2xl px-3 py-2.5 text-left whitespace-normal active:not-aria-[haspopup]:translate-y-0"
    >
      <WalletDot />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[15px] leading-[22px] font-medium text-pretty wrap-anywhere">
          {title}
        </span>
        {hint && (
          <span className="text-[13px] leading-[18px] font-normal text-pretty text-muted-foreground">
            {hint}
          </span>
        )}
      </span>
      {end}
    </Button>
  );
}

export const currentMark = <Check className="size-4 shrink-0 text-wallet-ink" aria-hidden />;

function Waiting({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-3 pb-1">
      <Spinner className="mt-0.5 size-5 shrink-0" />
      <p className="text-[15px] leading-[22px] text-pretty">{children}</p>
    </div>
  );
}

export function Plain({ children, muted = false }: { children: ReactNode; muted?: boolean }) {
  return (
    <p
      className={
        muted
          ? "text-[13px] leading-[18px] text-pretty text-muted-foreground"
          : "text-[15px] leading-[22px] text-pretty"
      }
    >
      {children}
    </p>
  );
}

/** The title and the body of the step the wallet choice is on. */
export function useWalletSteps({
  purpose,
  backLabel,
  onBack,
  onUseOurs,
}: {
  purpose: WalletPurpose;
  backLabel: string;
  onBack: () => void;
  /** Our own wallet instead, offered when no wallet was found. */
  onUseOurs: () => void;
}): { title: string; body: ReactNode } {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const { ask, search, connected } = state.wallets;
  const choose = {
    pay: actions.connectWallet,
    link: actions.startWithOwnWallet,
    move: actions.moveToOwnWallet,
  }[purpose];

  const back = (
    <Button
      variant="ghost"
      className={quietClass}
      onClick={() => {
        if (ask.status !== "idle") actions.leaveWalletAsk();
        onBack();
      }}
    >
      {backLabel}
    </Button>
  );

  if (ask.status === "asking") {
    const { name } = ask.wallet;
    return {
      title: t("source.asking.title", { wallet: name }),
      body: (
        <div className="flex flex-col gap-4">
          <Waiting>{t(`source.asking.${purpose}`, { wallet: name })}</Waiting>
          <Button variant="ghost" className={quietClass} onClick={actions.leaveWalletAsk}>
            {t("source.asking.cancel")}
          </Button>
        </div>
      ),
    };
  }

  if (ask.status === "failed") {
    const { wallet, reason } = ask;
    return {
      title: t("source.askFailed.title"),
      body: (
        <div className="flex flex-col gap-4">
          <Plain>{t(`source.askFailed.${reason}`, { wallet: wallet.name })}</Plain>
          <div className="flex flex-col gap-2 pt-1">
            <Button className={primaryClass} onClick={() => choose(wallet)}>
              {t("source.askFailed.retry")}
            </Button>
            {back}
          </div>
        </div>
      ),
    };
  }

  if (search.status === "done" && search.wallets.length > 0) {
    return {
      title: t("source.walletsTitle"),
      body: (
        <div className="flex flex-col gap-4">
          <ul className="flex flex-col gap-2" aria-label={t("source.walletsTitle")}>
            {search.wallets.map((wallet) => (
              <li key={wallet.id}>
                <WalletRow
                  title={wallet.name}
                  hint={wallet.id === "varial" ? t("source.formerly") : undefined}
                  current={connected?.id === wallet.id}
                  end={connected?.id === wallet.id ? currentMark : null}
                  onClick={() => choose(wallet)}
                />
              </li>
            ))}
          </ul>
          <Plain muted>{t(`source.approveNote.${purpose}`)}</Plain>
          {back}
        </div>
      ),
    };
  }

  if (search.status === "done") {
    return {
      title: t("source.noneTitle"),
      body: (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <Plain>{t("source.none")}</Plain>
            <p className="text-[15px] leading-[22px] text-pretty text-muted-foreground">
              {t(`source.noneNext.${purpose}`)}
            </p>
          </div>
          <div className="flex flex-col gap-2 pt-1">
            <Button className={primaryClass} onClick={onUseOurs}>
              {t(`source.useOurs.${purpose}`)}
            </Button>
            <Button variant="ghost" className={quietClass} onClick={actions.findWallets}>
              {t("source.lookAgain")}
            </Button>
          </div>
        </div>
      ),
    };
  }

  if (search.status === "failed") {
    return {
      title: t("source.walletsTitle"),
      body: (
        <div className="flex flex-col gap-4">
          <Plain>{t("source.searchFailed")}</Plain>
          <div className="flex flex-col gap-2 pt-1">
            <Button className={primaryClass} onClick={actions.findWallets}>
              {t("source.lookAgain")}
            </Button>
            {back}
          </div>
        </div>
      ),
    };
  }

  return {
    title: t("source.walletsTitle"),
    body: (
      <div className="flex flex-col gap-4">
        <Waiting>{t("source.looking")}</Waiting>
        {back}
      </div>
    ),
  };
}

/** Between steps of an open tray the keyboard focus moves to the new heading. */
export function useHeadingFocus(open: boolean, title: string): () => void {
  const [focusTitle, setFocusTitle] = useState<string | null>(null);
  useEffect(() => {
    if (!open || focusTitle === null) return;
    const id = window.setTimeout(() => {
      document
        .querySelector<HTMLElement>('[role="dialog"] h2[tabindex="-1"]')
        ?.focus({ preventScroll: true });
    }, 30);
    return () => window.clearTimeout(id);
  }, [open, focusTitle]);
  const [shownTitle, setShownTitle] = useState(title);
  if (shownTitle !== title) {
    setShownTitle(title);
    if (open) setFocusTitle(title);
  }
  // Called when the tray is opened again: the first step needs no help with the focus.
  return () => setFocusTitle(null);
}
