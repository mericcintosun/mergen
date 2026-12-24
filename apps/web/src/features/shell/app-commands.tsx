/**
 * The ⌘K / Ctrl K command menu for keyboard users. Plain commands only, and
 * only those that can run right now. It opens instantly: keyboard surfaces
 * do not animate.
 */
import { useTranslation } from "react-i18next";
import { useTheme } from "next-themes";
import { CommandMenu } from "@/components/brand";
import { useLanguage } from "@/i18n";
import { localPath } from "@/i18n/languages";
import { isOn } from "@/state/machine";
import { useMergen } from "@/state/store";
import { useNow } from "../shared/clock";

export interface AppCommandsProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Starts over, after a question when a number is still linked. */
  onStartOver: () => void;
  canStartOver: boolean;
}

type Item = { id: string; label: string; onSelect: () => void };

export function AppCommands({ open, onOpenChange, onStartOver, canStartOver }: AppCommandsProps) {
  const { t } = useTranslation();
  const language = useLanguage();
  const { setTheme } = useTheme();
  const { state, actions } = useMergen();
  const now = useNow();
  const trayBusy = state.pay.tray.kind === "sending";

  const items: Item[] = [];
  if (state.mine.kind === "start") {
    items.push({
      id: "start",
      label: t("command.actions.start"),
      onSelect: () => actions.changeTab("mine"),
    });
  }
  if (!trayBusy) {
    items.push({
      id: "pay-sample",
      label: t("command.actions.paySample"),
      onSelect: actions.paySample,
    });
  }
  if (state.mine.kind === "linked" && isOn(state.mine, now) && !trayBusy) {
    items.push({
      id: "pay-mine",
      label: t("command.actions.payMine"),
      onSelect: actions.payOwnNumber,
    });
  }
  if (state.tab !== "activity" && !trayBusy) {
    items.push({
      id: "activity",
      label: t("command.actions.activity"),
      onSelect: () => actions.changeTab("activity"),
    });
  }
  if (state.guide.hidden) {
    items.push({ id: "guide", label: t("command.actions.guide"), onSelect: actions.showGuide });
  }
  if (canStartOver) {
    items.push({
      id: "start-over",
      label: t("command.actions.startOver"),
      onSelect: onStartOver,
    });
  }

  // In a tab of their own, as in the menu: what is on this page is in its memory only.
  const read = (path: string) => () =>
    void window.open(localPath(path, language), "_blank", "noopener");
  const help: Item[] = [
    { id: "how", label: t("command.actions.howItWorks"), onSelect: read("/how-it-works") },
    { id: "privacy", label: t("command.actions.privacy"), onSelect: read("/privacy") },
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
