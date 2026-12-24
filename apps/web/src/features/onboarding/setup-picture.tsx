/**
 * What the steps are making, drawn beside them: a number and a wallet. It shows only what is
 * really there: the wallet appears when it was made, and the digits when the number is known.
 * The thread between the two is drawn on the next screen, once Stellar has the link.
 */
import { useTranslation } from "react-i18next";
import { AnimatePresence, m } from "motion/react";
import { NumberCard, WalletChip } from "@/components/brand";
import { settle } from "@/lib/motion";
import { setupSteps, type Mine } from "@/state/machine";
import type { Wallet } from "@/state/wallets/types";
import { EmptySlot, PhoneDot } from "../shared/parts";
import { useWalletName } from "../wallets/use-names";

export function SetupPicture({ mine, before = null }: { mine: Mine; before?: Wallet | null }) {
  const { t } = useTranslation();
  const nameOf = useWalletName();
  const setup = mine.kind === "setup" ? mine : null;
  const steps = setupSteps(mine, before);
  const wallet = steps.wallet === "done" ? (setup?.wallet ?? before) : null;
  // The person's own number is known a good while before its step is done.
  const number = setup?.number ?? null;

  return (
    <div
      role="img"
      aria-label={t("setup.picture")}
      className="dark relative isolate flex h-full items-center p-5 text-foreground sm:px-8 sm:py-10 lg:min-h-[440px]"
    >
      {/* Ink. On a large screen the paper of the page comes in under an arc, as on the first page
          of the site. That corner is cut out and not painted, so it is the page itself. */}
      <span aria-hidden className="setup-ink absolute inset-0 -z-10 rounded-[28px]" />
      <NumberCard
        e164={number}
        own={setup !== null && setup.source !== "demo"}
        state={number ? "owned" : steps.number === "active" ? "dealing" : "placeholder"}
        layoutId="number-card"
        className="w-full"
      >
        <div className="relative flex items-center justify-between gap-4 pt-5">
          <PhoneDot muted={!number} />
          <AnimatePresence mode="popLayout" initial={false}>
            {wallet ? (
              <m.span
                key="wallet"
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={settle}
              >
                <WalletChip label={nameOf(wallet)} />
              </m.span>
            ) : (
              <EmptySlot key="empty" />
            )}
          </AnimatePresence>
        </div>
      </NumberCard>
    </div>
  );
}
