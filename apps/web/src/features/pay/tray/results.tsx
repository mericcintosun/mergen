/** What a payment came to: on its way, sent, not sent, or nobody to send it to. */
import { useTranslation } from "react-i18next";
import { ArrowUpRight, Repeat } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DrawnCheck, Spinner } from "@/components/brand";
import { config } from "@/lib/config";
import { formatPhone } from "@/lib/format";
import {
  REPEAT_EVERY_SECONDS,
  REPEAT_TIMES,
  afterFailure,
  isMine,
  loginBehind,
  outlookOf,
  type OutcomeKind,
  type StandingOrder,
  type State,
  type Tray,
} from "@/state/machine";
import { useMergen } from "@/state/store";
import { clockText, dayText, useNow } from "../../shared/clock";
import { outlookText } from "../../shared/outlook";
import { ViewOnStellar, primaryClass, quietClass } from "../../shared/parts";
import { useUnlockMethod } from "../../wallets/use-names";
import { Buttons, Sentence, TrayNote, typed } from "./parts";

type TrayOf<K extends Tray["kind"]> = Extract<Tray, { kind: K }>;

export function SendingBody({ tray }: { tray: TrayOf<"sending"> }) {
  const { t } = useTranslation();
  const { actions } = useMergen();
  const method = useUnlockMethod();
  const asked = tray.stage === "approve";
  const number = formatPhone(tray.recipient.e164);
  const line = !asked
    ? t("tray.sending.body", { money: typed(tray.money), number })
    : tray.from.kind === "passkey"
      ? t("tray.sending.approvePasskey", { method })
      : t("tray.sending.approve");
  return (
    <div className="flex min-h-[104px] flex-col gap-4">
      <div className="flex items-start gap-3">
        <Spinner className="mt-0.5 size-5 shrink-0" />
        <Sentence>{line}</Sentence>
      </div>
      {/* Nothing moves until the wallet answers, so the person can still leave. */}
      {asked && tray.from.kind === "own" && (
        <Button variant="ghost" className={quietClass} onClick={actions.stopWaiting}>
          {t("tray.sending.stop")}
        </Button>
      )}
    </div>
  );
}

/** The quiet offer on a receipt: the same payment every month. */
function RepeatOffer({ tray }: { tray: TrayOf<"receipt"> }) {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const now = useNow();
  const method = useUnlockMethod();
  // Nobody pays themselves every month.
  if (isMine(state, tray.recipient.record)) return null;
  // A practice number is linked for a day only, and the SDK makes no order that goes by one.
  if (loginBehind(state, tray.recipient.record) === "practice") return null;
  // Our test wallet is gone when the page closes, and with it the way to stop the payments.
  if (tray.from.kind === "test") {
    return (
      <p className="text-center text-[14px] leading-5 text-pretty text-muted-foreground">
        {t("tray.receipt.repeatFrom", { method })}
      </p>
    );
  }
  if (tray.from.kind !== "passkey") return null;
  if (tray.order) return <Repeats order={tray.order} />;
  const asking = tray.repeat === "asking";
  return (
    <>
      {tray.repeat === "failed" && (
        <p role="alert" className="text-center text-[14px] leading-5">
          {t("tray.receipt.repeatFailed")}
        </p>
      )}
      <Button
        variant="outline"
        className={quietClass}
        disabled={asking}
        onClick={actions.repeatMonthly}
      >
        {asking ? <Spinner className="size-4" /> : <Repeat className="size-4" aria-hidden />}
        {t(asking ? "tray.receipt.repeating" : "tray.receipt.repeat")}
      </Button>
      {/* How often and when stands here before the press, and not only after it. */}
      <p className="text-center text-[13px] leading-[18px] text-pretty text-muted-foreground">
        {t("tray.receipt.repeatHint", {
          times: REPEAT_TIMES,
          date: dayText(now + REPEAT_EVERY_SECONDS * 1000),
        })}
      </p>
    </>
  );
}

/**
 * What was set up: how often, when the next one is due and what it takes. A link that ends
 * before that day is the usual case for a new number, so the receipt says it right away.
 */
function Repeats({ order }: { order: StandingOrder }) {
  const { t } = useTranslation();
  const { left, at, note } = outlookOf(order, useNow());
  return (
    <div
      role="status"
      className="flex flex-col gap-2 px-1 pt-1 text-center text-[14px] leading-5 text-pretty text-muted-foreground"
    >
      <p>{t("tray.receipt.repeats", { times: left })}</p>
      <p>{t("tray.receipt.repeatsNext", { date: dayText(at) })}</p>
      {note && <p className="text-foreground">{outlookText(t, note)}</p>}
    </div>
  );
}

/** They played the payer for their own number, so the payment is news for them as its owner. */
export const toSelf = (state: State, tray: TrayOf<"receipt">): boolean =>
  tray.from.kind === "test" && isMine(state, tray.recipient.record);

export function ReceiptBody({ tray }: { tray: TrayOf<"receipt"> }) {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const number = formatPhone(tray.recipient.e164);
  const money = typed(tray.money);
  const own = toSelf(state, tray);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-wallet-tint text-wallet-ink">
          <DrawnCheck size={20} delay={0.1} />
        </span>
        <Sentence strong>
          {own ? t("tray.receipt.own") : t("tray.receipt.sent", { money, number })}
        </Sentence>
      </div>
      {tray.note && <TrayNote note={tray.note} />}
      <Buttons>
        <Button className={primaryClass} onClick={actions.finishPayment}>
          {t("tray.receipt.done")}
        </Button>
        <RepeatOffer tray={tray} />
        <ViewOnStellar href={tray.href} className="self-center" />
      </Buttons>
    </div>
  );
}

export function FailedBody({ tray }: { tray: TrayOf<"failed"> }) {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  if (tray.unknown) return <UnknownBody tray={tray} />;

  const { reason } = tray;
  const next = {
    test: { label: t("tray.failed.useTest"), act: actions.payFromTestWallet },
    xlm: { label: t("tray.failed.useXlm"), act: actions.payInXlm },
    review: { label: t("tray.failed.retry"), act: actions.closeTray },
    retry: { label: t("tray.failed.retry"), act: actions.retrySend },
    none: null,
  }[afterFailure(state) ?? "none"];
  return (
    <div className="flex flex-col gap-4">
      <Sentence>
        {reason === "refused" ? t("tray.failed.body") : t(`tray.failed.reasons.${reason}`)}
      </Sentence>
      <Buttons>
        {next && (
          <Button className={primaryClass} onClick={next.act}>
            {next.label}
          </Button>
        )}
        <Button
          variant={next ? "ghost" : "default"}
          className={next ? quietClass : primaryClass}
          onClick={actions.closeTray}
        >
          {t("tray.close")}
        </Button>
      </Buttons>
    </div>
  );
}

/** The answer never came back, so "Nothing was sent" would be a guess. Looking comes first. */
function UnknownBody({ tray }: { tray: TrayOf<"failed"> }) {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const { payer } = state.guest;
  // For our test wallet: its page, with what it sent. For the person's wallet: the payment's
  // own page, so that the link does not carry their address.
  const testHref = payer && `${config.explorerUrl.replace(/\/+$/, "")}/account/${payer}`;
  const href = tray.from.kind === "test" ? testHref : tray.href;
  return (
    <div className="flex flex-col gap-4">
      <Sentence>{t("tray.failed.unknown")}</Sentence>
      <Buttons>
        {href && (
          <Button asChild className={primaryClass}>
            <a href={href} target="_blank" rel="noreferrer noopener">
              {t("tray.receipt.view")}
              <ArrowUpRight aria-hidden />
            </a>
          </Button>
        )}
        <Button
          variant={href ? "ghost" : "default"}
          className={href ? quietClass : primaryClass}
          onClick={actions.retrySend}
        >
          {t("tray.failed.retry")}
        </Button>
      </Buttons>
    </div>
  );
}

const OUTCOME_WORDS = {
  expired: "expired",
  conflict: "conflict",
  rate_limited: "rateLimited",
  unavailable: "unavailable",
  moved: "moved",
} as const satisfies Record<Exclude<OutcomeKind, "none">, string>;

/** After these, asking once more can help. */
const ASK_AGAIN: ReadonlySet<OutcomeKind> = new Set(["rate_limited", "unavailable", "moved"]);

/** The title of the tray when there is nobody to send to. */
export function useOutcomeTitle(): (tray: TrayOf<"outcome">) => string {
  const { t } = useTranslation();
  return ({ outcome, afterUnlink }) =>
    outcome === "none"
      ? t(afterUnlink ? "tray.outcome.none.afterOffTitle" : "tray.outcome.none.title")
      : t(`tray.outcome.${OUTCOME_WORDS[outcome]}.title`);
}

export function OutcomeBody({ tray }: { tray: TrayOf<"outcome"> }) {
  const { t } = useTranslation();
  const { actions } = useMergen();
  const now = useNow(1000);
  const { outcome, afterUnlink, retryUntil } = tray;
  if (outcome === "none") {
    // The person's own number, after they turned it off: the one thing to take away is that
    // the payment stopped.
    return (
      <div className="flex flex-col gap-4">
        <Sentence>
          {t(afterUnlink ? "tray.outcome.none.afterOff" : "tray.outcome.none.body")}
        </Sentence>
        <Buttons>
          <Button className={primaryClass} onClick={actions.finishPayment}>
            {t("tray.outcome.none.action")}
          </Button>
        </Buttons>
      </div>
    );
  }
  const words = OUTCOME_WORDS[outcome];
  const waiting = outcome === "rate_limited" && retryUntil !== null && retryUntil > now;
  const remaining = retryUntil ? clockText(t, retryUntil, now) : "";
  return (
    <div className="flex flex-col gap-4">
      <Sentence>{t(`tray.outcome.${words}.body`, { remaining })}</Sentence>
      <Buttons>
        <Button
          className={primaryClass}
          disabled={waiting}
          onClick={ASK_AGAIN.has(outcome) ? actions.retryLookup : actions.payDifferentNumber}
        >
          {t(`tray.outcome.${words}.action`)}
        </Button>
        <Button variant="ghost" className={quietClass} onClick={actions.closeTray}>
          {t("tray.close")}
        </Button>
      </Buttons>
    </div>
  );
}
