/**
 * The guided loop pill. It advances only on real completions reported by the
 * store: claimed, a payment arrived, revoked, and paying again found no one.
 */
import { useTranslation } from "react-i18next";
import { TrailPill } from "@/components/mergen";
import { trailCurrent } from "@/state/machine";
import { useMergen } from "@/state/store";

const HINTS = [
  "trail.hints.step1",
  "trail.hints.step2",
  "trail.hints.step3",
  "trail.hints.step4",
] as const;
const STEPS = ["trail.step1", "trail.step2", "trail.step3", "trail.step4"] as const;

export function Trail() {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const { trail } = state;
  if (trail.view === "hidden") return null;

  const current = trailCurrent(trail);
  const position = current === "done" ? STEPS.length : current + 1;

  return (
    <TrailPill
      steps={STEPS.map((key, i) => ({ label: t(key), done: trail.done[i] ?? false }))}
      current={current}
      hint={current === "done" ? "" : t(HINTS[current] ?? HINTS[0])}
      doneText={t("trail.done")}
      expanded={trail.view === "expanded"}
      onExpandedChange={(open) => (open ? actions.expandTrail() : actions.collapseTrail())}
      onDismiss={actions.hideTrail}
      onRestart={actions.restartTrail}
      labels={{
        title: t("trail.title", { current: position, total: STEPS.length }),
        hide: t("trail.hide"),
        restart: t("trail.restart"),
      }}
    />
  );
}
