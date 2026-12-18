/**
 * The card's link: the clay phone end joined to the pine wallet chip by the signature arc. It
 * draws once for every wallet the number is linked to, rests as a faint connector, and is cut
 * once when the number is turned off. The wallet goes by its name; no address is shown.
 */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LinkArc, WalletChip, type LinkArcState } from "@/components/brand";
import { PhoneDot } from "@/features/shared/parts";

/** Links whose arc already played in this tab (memory only). */
const linked = new Set<string>();
const cut = new Set<string>();

export interface LinkRowProps {
  /** Identifies this link within the tab: the number and the wallet it leads to. */
  claimKey: string;
  off: boolean;
  /** The name of the wallet. */
  wallet: string;
}

function initial(key: string, off: boolean): LinkArcState {
  if (off) return cut.has(key) ? "idle" : "cut";
  return linked.has(key) ? "linked" : "linking";
}

/** A new link is a new row, so its arc draws again. */
export function LinkRow(props: LinkRowProps) {
  return <Row key={props.claimKey} {...props} />;
}

function Row({ claimKey, off, wallet }: LinkRowProps) {
  const { t } = useTranslation();
  const phoneRef = useRef<HTMLSpanElement>(null);
  const walletRef = useRef<HTMLSpanElement>(null);
  const [arc, setArc] = useState<LinkArcState>(() => initial(claimKey, off));
  const [wasOff, setWasOff] = useState(off);

  // The card stays mounted when the number is turned off: cut the connector once.
  if (off !== wasOff) {
    setWasOff(off);
    setArc(initial(claimKey, off));
  }
  useEffect(() => {
    (off ? cut : linked).add(claimKey);
  }, [claimKey, off]);

  return (
    <div className="relative flex items-center justify-between gap-4 pt-5">
      <span className="sr-only">{off ? "" : t("number.leadsTo", { wallet })}</span>
      <LinkArc
        fromRef={phoneRef}
        toRef={walletRef}
        state={arc}
        direction="wallet-to-number"
        lift={28}
        onDone={() => setArc((s) => (s === "linking" ? "linked" : s === "cut" ? "idle" : s))}
      />
      <PhoneDot ref={phoneRef} muted={off} />
      <WalletChip ref={walletRef} label={wallet} muted={off} showCheck={!off && arc === "linked"} />
    </div>
  );
}
