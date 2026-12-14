/**
 * The ⌘K / Ctrl K command menu for keyboard users. Plain commands only, and
 * only those that can run right now. It opens instantly: keyboard surfaces
 * do not animate.
 */
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { useTheme } from "next-themes";
import { CommandMenu } from "@/components/mergen";
import { claimOf } from "@/state/machine";
import { useMergen } from "@/state/store";

export interface AppCommandsProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Opens the two-button unlink confirm. */
  onRevoke: () => void;
  /** Starts over, after a question when a number is still linked. */
  onStartOver: () => void;
  canStartOver: boolean;
}

type Item = { id: string; label: string; onSelect: () => void };

export function AppCommands({
  open,
  onOpenChange,
  onRevoke,
  onStartOver,
  canStartOver,
}: AppCommandsProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { setTheme } = useTheme();
  const { state, actions } = useMergen();
  const claim = claimOf(state.mine);
  const trayBusy = state.pay.tray.kind === "sending";

  const items: Item[] = [];
  if (state.mine.kind === "take") {
    items.push({ id: "take", label: t("command.actions.take"), onSelect: actions.takeNumber });
  }
  if (!trayBusy) {
    items.push({
      id: "pay-sample",
      label: t("command.actions.paySample"),
      onSelect: actions.paySample,
    });
  }
  if (claim && state.mine.kind === "claimed" && !trayBusy) {
    items.push({
      id: "pay-mine",
      label: t("command.actions.payMine"),
      onSelect: actions.payOwnNumber,
    });
    items.push({ id: "revoke", label: t("command.actions.revoke"), onSelect: onRevoke });
  }
  if (state.tab !== "activity" && !trayBusy) {
    items.push({
      id: "activity",
      label: t("command.actions.activity"),
      onSelect: () => actions.changeTab("activity"),
    });
  }
  if (state.trail.view === "hidden") {
    items.push({
      id: "show-trail",
      label: t("command.actions.showTrail"),
      onSelect: actions.showTrail,
    });
  }
  items.push({
    id: "restart-trail",
    label: t("command.actions.restartTrail"),
    onSelect: actions.restartTrail,
  });
  if (canStartOver) {
    items.push({
      id: "start-over",
      label: t("command.actions.startOver"),
      onSelect: onStartOver,
    });
  }

  const help: Item[] = [
    {
      id: "how",
      label: t("command.actions.howItWorks"),
      onSelect: () => navigate("/how-it-works"),
    },
    { id: "privacy", label: t("command.actions.privacy"), onSelect: () => navigate("/privacy") },
  ];

  const appearance: Item[] = [
    {
      id: "theme-system",
      label: t("command.actions.themeSystem"),
      onSelect: () => setTheme("system"),
    },
    {
      id: "theme-light",
      label: t("command.actions.themeLight"),
      onSelect: () => setTheme("light"),
    },
    { id: "theme-dark", label: t("command.actions.themeDark"), onSelect: () => setTheme("dark") },
  ];

  return (
    <CommandMenu
      open={open}
      onOpenChange={onOpenChange}
      title={t("command.title")}
      placeholder={t("command.placeholder")}
      empty={t("command.empty")}
      groups={[
        { heading: t("command.groups.actions"), items },
        { heading: t("command.groups.help"), items: help },
        { heading: t("command.groups.appearance"), items: appearance },
      ]}
    />
  );
}
