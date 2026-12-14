/**
 * The owned card's link: the clay phone end joined to the pine wallet chip
 * ("Your demo wallet", or the name of the person's own) by the signature arc. It draws once per claim, rests as a faint
 * connector, and is cut once when the number is unlinked. No address is shown.
 */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LinkArc, WalletChip, type LinkArcState } from "@/components/mergen";
import { PhoneDot } from "../parts";

/** Claims whose arc already played in this tab (memory only). */
const linked = new Set<string>();
const cut = new Set<string>();

export interface LinkRowProps {
  /** Identifies this claim within the tab, e.g. its claim time. */
  claimKey: string;
  revoked: boolean;
  /** The name of the person's own wallet, or null for the demo wallet. */
  wallet: string | null;
}

function initial(key: string, revoked: boolean): LinkArcState {
  if (revoked) return cut.has(key) ? "idle" : "cut";
  return linked.has(key) ? "linked" : "linking";
}

export function LinkRow({ claimKey, revoked, wallet }: LinkRowProps) {
  const { t } = useTranslation();
  const phoneRef = useRef<HTMLSpanElement>(null);
  const walletRef = useRef<HTMLSpanElement>(null);
  const [arc, setArc] = useState<LinkArcState>(() => initial(claimKey, revoked));
  const [wasRevoked, setWasRevoked] = useState(revoked);

  // The card stays mounted from claimed to unlinked: cut the connector once.
  if (revoked !== wasRevoked) {
    setWasRevoked(revoked);
    setArc(initial(claimKey, revoked));
  }
  useEffect(() => {
    (revoked ? cut : linked).add(claimKey);
  }, [claimKey, revoked]);

  return (
    <div className="relative flex items-center justify-between gap-4 pt-5">
      <span className="sr-only">
        {revoked ? "" : wallet ? t("getPaid.ownLinkLabel", { wallet }) : t("getPaid.linkLabel")}
      </span>
      <LinkArc
        fromRef={phoneRef}
        toRef={walletRef}
        state={arc}
        direction="wallet-to-number"
        lift={28}
        onDone={() => setArc((s) => (s === "linking" ? "linked" : s === "cut" ? "idle" : s))}
      />
      <PhoneDot ref={phoneRef} muted={revoked} />
      <WalletChip
        ref={walletRef}
        label={wallet ?? t("getPaid.wallet")}
        muted={revoked}
        showCheck={!revoked && arc === "linked"}
      />
    </div>
  );
}
