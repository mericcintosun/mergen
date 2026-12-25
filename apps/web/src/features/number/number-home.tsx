/**
 * The number at work: the card with its pictures, and the three things a person does with a
 * number: share it, change the wallet behind it, turn it off. Under them, how long the link
 * lasts, and a way to keep it longer. Next to it on a large screen, and under it on a phone: the
 * next thing worth trying, what is in the wallet, and what arrived.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AnimatePresence, m } from "motion/react";
import { ArrowLeftRight, Power, Share2 } from "lucide-react";
import { NumberCard, Pictures, Spinner } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { textSwap } from "@/lib/motion";
import { cn } from "@/lib/utils";
import {
  claimOf,
  guideChanges,
  isOn,
  isTrying,
  loginBehind,
  newsOf,
  type Mine,
} from "@/state/machine";
import { formatMoney } from "@/state/money";
import { useMergen } from "@/state/store";
import type { Wallet } from "@/state/wallets/types";
import { GuideCard } from "../guide/guide-card";
import { useNow } from "../shared/clock";
import { Column, TwoColumns } from "../shared/columns";
import { LoginLine, quietClass } from "../shared/parts";
import { useUnlockMethod, useWalletName } from "../wallets/use-names";
import { Balance } from "./balance";
import { Incoming } from "./incoming";
import { KeepLonger } from "./keep-longer";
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
  const [tray, setTray] = useState<OpenTray>(null);
  const { mine } = state;
  const claim = claimOf(mine);
  const on = isOn(mine, now);
  const line = useStatusLine(on, now);
  if (!claim || mine.kind === "unlinked") return null;

  const { number, record, wallet } = claim;
  const busy = mine.kind !== "linked";
  const login = loginBehind(state, record);
  const asked = walletAsked(mine)?.kind === "own";
  // The way out of a change stands under the words that say what is awaited, so both stay here.
  const inGuide = on && !asked && guideChanges(state);

  return (
    <TwoColumns>
      <Column>
        <div className="order-1 flex flex-col gap-5">
          <NumberCard
            e164={number}
            state="owned"
            layoutId="number-card"
            chips={on && login && <LoginLine login={login} />}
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
              off={!on}
              wallet={nameOf(wallet)}
            />
          </NumberCard>

          {/* While the guide has the same words this line keeps its place, and is only heard. */}
          <p
            className={cn("text-center text-[15px] leading-[22px]", inGuide && "opacity-0")}
            role="status"
          >
            <AnimatePresence mode="popLayout" initial={false}>
              {/* Keyed by its words, and given them here: a line on its way out keeps its own. */}
              <m.span
                key={line.words}
                role={line.problem ? "alert" : undefined}
                className={cn("inline-flex items-center gap-2", line.problem && "text-destructive")}
                {...textSwap}
              >
                {line.busy && <Spinner className="size-4" />}
                {line.words}
              </m.span>
            </AnimatePresence>
          </p>
          {/* Nothing happens until the wallet answers, so the person can still leave. */}
          {asked && (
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
          {/* A number that does not lead here is not one to share, and Stellar does not move it.
              To turn it off then would only throw away what waits for the person: their three
              pictures, and the payments that go on once they link it again. */}
          <ActionButton icon={Share2} onClick={() => share(claim)} disabled={busy || !on}>
            {t("number.share")}
          </ActionButton>
          <ActionButton
            icon={ArrowLeftRight}
            onClick={() => setTray("move")}
            disabled={busy || !on || isTrying(state)}
            opens
          >
            {t("number.move")}
          </ActionButton>
          <ActionButton icon={Power} onClick={() => setTray("off")} disabled={busy || !on} opens>
            {t("number.off")}
          </ActionButton>
        </div>

        <KeepLonger className="order-4" />
      </Column>

      <Column>
        {/* Nothing in it works without the link. The one thing to do then is to link it again. */}
        {on && (
          <GuideCard
            className="order-2"
            onMove={() => setTray("move")}
            onTurnOff={() => setTray("off")}
            working={inGuide ? line.words : undefined}
          />
        )}
        <Balance className="order-5" />
        <Incoming className="order-6" />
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

/**
 * One line on how the number is doing, or what the last change came to. What comes of keeping it
 * longer is said next to that button (keep-longer.tsx).
 */
function useStatusLine(
  on: boolean,
  now: number,
): { words: string; problem: boolean; busy: boolean } {
  const { t } = useTranslation();
  const { state } = useMergen();
  const nameOf = useWalletName();
  const method = useUnlockMethod();
  const { mine } = state;
  const busy = mine.kind === "moving" || mine.kind === "unlinking";
  const line = (words: string, problem = false) => ({ words, problem, busy });

  const asked = walletAsked(mine);
  if (asked?.kind === "passkey") return line(t("tray.sending.approvePasskey", { method }));
  if (asked) return line(t("move.approve", { wallet: nameOf(asked) }));
  if (mine.kind === "moving") {
    const preparing = ["wallet", "money", "making"].includes(mine.stage);
    return line(t(preparing ? "move.money" : "move.moving"));
  }
  if (mine.kind === "unlinking") return line(t("off.working"));
  if (mine.kind === "linked" && mine.problem && mine.problem.what !== "keep") {
    const { what, reason } = mine.problem;
    return line(t(what === "move" ? `move.errors.${reason}` : `off.errors.${reason}`), true);
  }
  // Somebody else has the number by now, and people can pay them. That is said at the button.
  if (mine.kind === "linked" && mine.problem?.reason === "taken") return line("");
  if (!on) return line(t("keep.nobody"));
  // Right after a move the card shows another wallet, and the line says what stayed. Money that
  // arrives is listed further down, so for a while the line says that as well.
  const news = newsOf(state, now);
  if (news?.kind === "received")
    return line(t("number.arrivedHere", { money: formatMoney(news.amount, news.currency) }));
  return line(t(news ? "move.done" : "number.ready"));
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
