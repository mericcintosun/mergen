/**
 * "From:" on Pay, and the tray it opens: which wallet the money comes from.
 *
 * Two choices: our test wallet (made in this tab, with free test money) or the
 * person's own Stellar wallet in this browser. The list of wallets and every
 * step around it is drawn here, in the app's own words. A wallet is named by
 * the name its maker gave it and nothing else: its address is never shown.
 *
 * Honesty rules kept here:
 * - "No wallet found" is said only after the search really ran and found none.
 * - While a wallet is asked for access the tray waits for its real answer;
 *   leaving drops a late answer (see leaveWalletAsk in effects.ts).
 */
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Check, ChevronDown, ChevronRight, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MorphTray, Spinner } from "@/components/mergen";
import type { Source } from "@/state/machine";
import { useMergen } from "@/state/store";
import { primaryClass, quietClass } from "../parts";

type Step = "source" | "wallets";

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

function Row({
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
        <span className="truncate text-[15px] leading-[22px] font-medium">{title}</span>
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

function Waiting({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-3 pb-1">
      <Spinner className="mt-0.5 size-5 shrink-0" />
      <p className="text-[15px] leading-[22px] text-pretty">{children}</p>
    </div>
  );
}

function Plain({ children, muted = false }: { children: ReactNode; muted?: boolean }) {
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

export function SourceControl() {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const { wallets } = state;
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>("source");

  // Once a wallet has given access the choice is made: the tray closes by itself.
  const [seenConnected, setSeenConnected] = useState(wallets.connected);
  if (seenConnected !== wallets.connected) {
    setSeenConnected(wallets.connected);
    if (wallets.connected && open && step === "wallets") setOpen(false);
  }

  const paysFromOwn = wallets.source === "own" && wallets.connected !== null;
  const name = paysFromOwn && wallets.connected ? wallets.connected.name : t("source.test");

  const close = () => {
    setOpen(false);
    if (wallets.ask.status !== "idle") actions.leaveWalletAsk();
  };
  const choose = (source: Source) => {
    actions.chooseSource(source);
    close();
  };
  const openList = () => {
    setStep("wallets");
    actions.findWallets();
  };

  const check = <Check className="size-4 shrink-0 text-wallet-ink" aria-hidden />;
  const back = (
    <Button
      variant="ghost"
      className={quietClass}
      onClick={() => {
        if (wallets.ask.status !== "idle") actions.leaveWalletAsk();
        setStep("source");
      }}
    >
      {t("source.back")}
    </Button>
  );

  let title: string;
  let body: ReactNode;
  const { ask, search } = wallets;

  if (step === "source") {
    title = t("source.title");
    body = (
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Row
            title={t("source.test")}
            hint={t("source.testHint")}
            current={!paysFromOwn}
            end={!paysFromOwn ? check : null}
            onClick={() => choose("test")}
          />
          {wallets.connected ? (
            <Row
              title={wallets.connected.name}
              hint={t("source.own")}
              current={paysFromOwn}
              end={paysFromOwn ? check : null}
              onClick={() => choose("own")}
            />
          ) : (
            <Row
              title={t("source.own")}
              hint={t("source.ownHint")}
              end={<ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
              onClick={openList}
            />
          )}
        </div>
        <Plain muted>{t("source.footnote")}</Plain>
        <div className="flex flex-col gap-1">
          {wallets.connected && (
            <Button variant="ghost" className={quietClass} onClick={openList}>
              {t("source.another")}
            </Button>
          )}
          <Button variant="ghost" className={quietClass} onClick={close}>
            {t("tray.close")}
          </Button>
        </div>
      </div>
    );
  } else if (ask.status === "asking") {
    title = t("source.asking.title", { wallet: ask.wallet.name });
    body = (
      <div className="flex flex-col gap-4">
        <Waiting>{t("source.asking.body", { wallet: ask.wallet.name })}</Waiting>
        <Button variant="ghost" className={quietClass} onClick={actions.leaveWalletAsk}>
          {t("source.asking.cancel")}
        </Button>
      </div>
    );
  } else if (ask.status === "failed") {
    const wallet = ask.wallet;
    title = t("source.askFailed.title");
    body = (
      <div className="flex flex-col gap-4">
        <Plain>{t(`source.askFailed.${ask.reason}`, { wallet: wallet.name })}</Plain>
        <div className="flex flex-col gap-2 pt-1">
          <Button className={primaryClass} onClick={() => actions.connectWallet(wallet)}>
            {t("source.askFailed.retry")}
          </Button>
          {back}
        </div>
      </div>
    );
  } else if (search.status === "done" && search.wallets.length > 0) {
    title = t("source.walletsTitle");
    body = (
      <div className="flex flex-col gap-4">
        <ul className="flex flex-col gap-2" aria-label={t("source.walletsTitle")}>
          {search.wallets.map((wallet) => (
            <li key={wallet.id}>
              <Row
                title={wallet.name}
                hint={wallet.id === "varial" ? t("source.formerly") : undefined}
                current={wallets.connected?.id === wallet.id}
                end={wallets.connected?.id === wallet.id ? check : null}
                onClick={() => actions.connectWallet(wallet)}
              />
            </li>
          ))}
        </ul>
        <Plain muted>{t("source.approveNote")}</Plain>
        {back}
      </div>
    );
  } else if (search.status === "done") {
    title = t("source.noneTitle");
    body = (
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <Plain>{t("source.none")}</Plain>
          <p className="text-[15px] leading-[22px] text-pretty text-muted-foreground">
            {t("source.noneNext")}
          </p>
        </div>
        <div className="flex flex-col gap-2 pt-1">
          <Button className={primaryClass} onClick={() => choose("test")}>
            {t("source.useTest")}
          </Button>
          <Button variant="ghost" className={quietClass} onClick={actions.findWallets}>
            {t("source.lookAgain")}
          </Button>
        </div>
      </div>
    );
  } else if (search.status === "failed") {
    title = t("source.walletsTitle");
    body = (
      <div className="flex flex-col gap-4">
        <Plain>{t("source.searchFailed")}</Plain>
        <div className="flex flex-col gap-2 pt-1">
          <Button className={primaryClass} onClick={actions.findWallets}>
            {t("source.lookAgain")}
          </Button>
          {back}
        </div>
      </div>
    );
  } else {
    title = t("source.walletsTitle");
    body = (
      <div className="flex flex-col gap-4">
        <Waiting>{t("source.looking")}</Waiting>
        {back}
      </div>
    );
  }

  // Between steps the keyboard focus moves to the new heading, like the payment tray.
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

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        aria-haspopup="dialog"
        onClick={() => {
          setStep("source");
          setFocusTitle(null);
          setOpen(true);
        }}
        className="-ml-2 h-11 max-w-full min-w-0 shrink gap-1 rounded-xl px-2 text-[14px] font-normal text-muted-foreground"
      >
        <span className="shrink-0">{t("source.from")}</span>
        <span className="truncate font-medium text-foreground">{name}</span>
        <ChevronDown className="size-4 shrink-0" aria-hidden />
      </Button>
      <MorphTray
        open={open}
        onOpenChange={(next) => {
          if (!next) close();
        }}
        tone="neutral"
        title={title}
        dismissible
      >
        {body}
      </MorphTray>
    </>
  );
}
