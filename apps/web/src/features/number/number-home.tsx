/**
 * The number at work: the card with its pictures, and the three things a person does with a
 * number: share it, change the wallet behind it, turn it off. Next to it on a large screen, and
 * under it on a phone: the next thing worth trying, what is in the wallet, and what arrived.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AnimatePresence, m } from "motion/react";
import { ArrowLeftRight, Power, Share2 } from "lucide-react";
import { NumberCard, Pictures, Spinner } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { textSwap } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { loginBehind, type Mine } from "@/state/machine";
import { useMergen } from "@/state/store";
import type { Wallet } from "@/state/wallets/types";
import { GuideCard } from "../guide/guide-card";
import { endsText, useNow } from "../shared/clock";
import { Column, TwoColumns } from "../shared/columns";
import { LoginLine, quietClass } from "../shared/parts";
import { useUnlockMethod, useWalletName } from "../wallets/use-names";
import { Balance } from "./balance";
import { Incoming } from "./incoming";
import { LinkRow } from "./link-row";
import { MoveTray } from "./move-tray";
import { OffTray } from "./off-tray";
import { useShare } from "./use-share";

type OpenTray = "move" | "off" | null;

export function NumberHome() {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const now = useNow();
  const nameOf = useWalletName();
  const share = useShare();
  const line = useStatusLine();
  const [tray, setTray] = useState<OpenTray>(null);
  const { mine } = state;
  if (mine.kind !== "linked" && mine.kind !== "moving" && mine.kind !== "unlinking") return null;

  const { number, record, wallet } = mine.claim;
  const busy = mine.kind !== "linked";
  const login = loginBehind(state, record);
  const ends = endsText(t, record.expiresAt, now);

  return (
    <TwoColumns>
      <Column>
        <div className="order-1 flex flex-col gap-5">
          <NumberCard
            e164={number}
            state="owned"
            layoutId="number-card"
            chips={login && <LoginLine login={login} />}
            footer={
              <div className="flex items-center justify-between gap-4">
                <p className="min-w-0">
                  <span className="block text-[15px] leading-5 font-medium">
                    {t("pictures.mine")}
                  </span>
                  <span className="mt-0.5 block text-[13px] leading-[18px] text-pretty text-muted-foreground">
                    {t("pictures.mineHint")}
                  </span>
                </p>
                <Pictures mark={record.mark} />
              </div>
            }
          >
            <LinkRow
              claimKey={`${record.identifier}:${record.owner}`}
              off={false}
              wallet={nameOf(wallet)}
            />
          </NumberCard>

          <p className="text-center text-[15px] leading-[22px]" role="status">
            <AnimatePresence mode="popLayout" initial={false}>
              {/* Keyed by its words, and given them here: a line on its way out keeps its own. */}
              <m.span
                key={line.words}
                role={line.problem ? "alert" : undefined}
                className={cn("inline-flex items-center gap-2", line.problem && "text-destructive")}
                {...textSwap}
              >
                {busy && <Spinner className="size-4" />}
                {line.words}
              </m.span>
            </AnimatePresence>
          </p>
          {/* Nothing happens until the wallet answers, so the person can still leave. */}
          {walletAsked(mine)?.kind === "own" && (
            <Button
              variant="ghost"
              className={cn(quietClass, "-mt-3 w-auto self-center px-4")}
              onClick={actions.stopChange}
            >
              {t("off.stop")}
            </Button>
          )}
        </div>

        <div className="order-3 grid grid-cols-3 gap-2">
          <ActionButton icon={Share2} onClick={() => share(mine.claim)} disabled={busy}>
            {t("number.share")}
          </ActionButton>
          <ActionButton icon={ArrowLeftRight} onClick={() => setTray("move")} disabled={busy} opens>
            {t("number.move")}
          </ActionButton>
          <ActionButton icon={Power} onClick={() => setTray("off")} disabled={busy} opens>
            {t("number.off")}
          </ActionButton>
        </div>

        <p className="order-6 text-center text-[13px] leading-[18px] text-muted-foreground">
          {/* A number changes hands, so Telegram is asked again when the link has ended. */}
          {login === "telegram" ? t("number.renew", { ends }) : ends}
        </p>
      </Column>

      <Column>
        <GuideCard
          className="order-2"
          onMove={() => setTray("move")}
          onTurnOff={() => setTray("off")}
        />
        <Balance className="order-4" />
        <Incoming className="order-5" />
      </Column>

      <MoveTray open={tray === "move"} onClose={() => setTray(null)} />
      <OffTray open={tray === "off"} onClose={() => setTray(null)} />
    </TwoColumns>
  );
}

/** The wallet that has to approve a change right now, or null. */
function walletAsked(mine: Mine): Wallet | null {
  if ((mine.kind !== "moving" && mine.kind !== "unlinking") || mine.stage !== "approve")
    return null;
  return mine.kind === "moving" ? mine.asked : mine.claim.wallet;
}

/** One line on how the number is doing, or what the last change came to. */
function useStatusLine(): { words: string; problem: boolean } {
  const { t } = useTranslation();
  const { state } = useMergen();
  const nameOf = useWalletName();
  const method = useUnlockMethod();
  const { mine, guide } = state;
  const line = (words: string, problem = false) => ({ words, problem });

  const asked = walletAsked(mine);
  if (asked?.kind === "passkey") return line(t("tray.sending.approvePasskey", { method }));
  if (asked) return line(t("move.approve", { wallet: nameOf(asked) }));
  if (mine.kind === "moving") {
    const preparing = mine.stage === "money" || mine.stage === "wallet";
    return line(t(preparing ? "move.money" : "move.moving"));
  }
  if (mine.kind === "unlinking") return line(t("off.working"));
  if (mine.kind === "linked" && mine.problem) {
    const { what, reason } = mine.problem;
    return line(t(what === "move" ? `move.errors.${reason}` : `off.errors.${reason}`), true);
  }
  // Right after a move the card shows another wallet, and the line says what stayed.
  return line(t(guide.done.move && !guide.done.unlink ? "move.done" : "number.ready"));
}

function ActionButton({
  icon: Icon,
  opens = false,
  children,
  ...rest
}: {
  icon: typeof Share2;
  opens?: boolean;
  children: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      variant="outline"
      aria-haspopup={opens ? "dialog" : undefined}
      // From the top, so that the three icons share a line when one label needs two.
      className={`${quietClass} h-auto min-h-[68px] flex-col justify-start gap-1.5 bg-card px-2 py-[13px] text-[13px] leading-4 font-medium whitespace-normal shadow-card`}
      {...rest}
    >
      <Icon className="size-[18px]" strokeWidth={1.9} aria-hidden />
      {children}
    </Button>
  );
}
