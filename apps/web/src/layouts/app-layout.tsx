/**
 * The app layout for /app (My number), /app/pay (Pay) and /app/activity (Activity).
 *
 * It owns everything the tabs share, so state survives switching between
 * them: the in-memory state provider, the header bar (the logo, the light and
 * dark switch and one menu), the tab nav, the payment tray, the guide pill,
 * the ⌘K menu and the unlink confirm.
 *
 * The route and the state's tab are kept in step both ways. On first mount
 * the route decides the tab, so a deep link to /app/pay or a reload on it
 * opens Pay. After that, a tap on the nav changes the route and the state
 * follows; an action that opens Pay (for example "Pay it from our test
 * wallet") changes the state and the route follows. No route carries a phone
 * number.
 */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { m } from "motion/react";
import { Outlet, useLocation, useNavigate } from "react-router";
import { AppShell, BrandLink, HeaderBar, SegmentedNav, ThemeToggle } from "@/components/mergen";
import { config } from "@/lib/config";
import { enter } from "@/lib/motion";
import { createInitialState, type State, type Tab } from "@/state/machine";
import { payTerms } from "@/state/money";
import { MergenProvider, useMergen } from "@/state/store";
import { RevokeConfirm } from "@/screens/mine/revoke-confirm";
import { AppCommands } from "@/screens/shell/app-commands";
import { AppMenu } from "@/screens/shell/app-menu";
import { StartOverConfirm } from "@/screens/shell/start-over-confirm";
import { Trail } from "@/screens/shell/trail";
import { useArrivalToast } from "@/screens/shell/use-arrival-toast";
import { useWarmUp } from "@/screens/shell/use-warm-up";
import { PayTray } from "@/screens/tray/pay-tray";

const PATHS: Record<Tab, string> = { mine: "/app", pay: "/app/pay", activity: "/app/activity" };

function tabOf(pathname: string): Tab {
  if (/\/app\/pay\/?$/.test(pathname)) return "pay";
  if (/\/app\/activity\/?$/.test(pathname)) return "activity";
  return "mine";
}

/**
 * Keeps the route and the state's tab in step, whichever one moved.
 *
 * The provider starts on the route's tab (see AppLayout), so there is nothing
 * to reconcile on first mount, and the effect is safe to run twice there.
 */
function useTabSync() {
  const { state, actions } = useMergen();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const routeTab = tabOf(pathname);
  const sending = state.pay.tray.kind === "sending";
  /** The tab the route and the state last agreed on. */
  const agreed = useRef<Tab>(routeTab);

  useEffect(() => {
    if (state.tab === routeTab) {
      agreed.current = routeTab;
      return;
    }
    if (routeTab === agreed.current) {
      // The state moved (an action opened the other tab): the route follows.
      navigate(PATHS[state.tab]);
    } else if (sending) {
      // The route moved (back or forward) while a payment is being sent. The
      // tab is locked until it finishes, so the route returns to it.
      navigate(PATHS[state.tab], { replace: true });
    } else {
      // The route moved (a tab tap, back or forward): the state follows.
      actions.changeTab(routeTab);
    }
  }, [state.tab, routeTab, sending, actions, navigate]);
}

function AppFrame() {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [commandsOpen, setCommandsOpen] = useState(false);
  const [revokeOpen, setRevokeOpen] = useState(false);
  const [startOverOpen, setStartOverOpen] = useState(false);

  useTabSync();
  useArrivalToast();
  useWarmUp();
  // The command menu listens for its own shortcut (Cmd+K or Ctrl+K): a second listener here
  // would close it on the same key press.

  // The page title never carries a number: it is always "Mergen".
  useEffect(() => {
    document.title = "Mergen";
  }, []);

  const trayKind = state.pay.tray.kind;
  const busy =
    state.mine.kind === "claiming" || state.mine.kind === "revoking" || trayKind === "sending";
  // There is something to start over from: a number, a list of activity, or another tab.
  const canStartOver =
    !busy && (state.mine.kind !== "take" || state.tab !== "mine" || state.activity.length > 0);
  // A number that is still linked is worth a question: it cannot be unlinked here afterwards.
  const startOver = () =>
    state.mine.kind === "claimed" ? setStartOverOpen(true) : actions.startOver();

  return (
    <AppShell
      header={
        <HeaderBar
          brand={<BrandLink label={t("shell.home")} />}
          actions={
            <>
              <ThemeToggle />
              <AppMenu onStartOver={startOver} canStartOver={canStartOver} />
            </>
          }
        />
      }
      trail={<Trail />}
    >
      <SegmentedNav
        aria-label={t("shell.tabs.label")}
        layoutId="app-tab"
        disabled={trayKind === "sending"}
        className="mb-5"
        items={[
          { to: PATHS.mine, label: t("shell.tabs.mine"), end: true },
          { to: PATHS.pay, label: t("shell.tabs.pay") },
          { to: PATHS.activity, label: t("activity.title") },
        ]}
      />

      {/* A short crossfade between tabs; the header and nav stay put. */}
      <m.div
        key={pathname}
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0, transition: enter }}
      >
        <Outlet />
      </m.div>

      <PayTray />
      <AppCommands
        open={commandsOpen}
        onOpenChange={setCommandsOpen}
        onRevoke={() => setRevokeOpen(true)}
        onStartOver={startOver}
        canStartOver={canStartOver}
      />
      <RevokeConfirm
        open={revokeOpen}
        onOpenChange={setRevokeOpen}
        onConfirmed={() => navigate(PATHS.mine)}
      />
      <StartOverConfirm
        open={startOverOpen}
        onOpenChange={setStartOverOpen}
        onUnlink={() => navigate(PATHS.mine)}
      />
    </AppShell>
  );
}

export default function AppLayout() {
  const { pathname } = useLocation();
  // On first mount the route decides the tab: /app/pay opens Pay, also after a reload.
  const [initialState] = useState<State>(() => ({
    ...createInitialState(payTerms(config.pay)),
    tab: tabOf(pathname),
  }));
  return (
    <MergenProvider initialState={initialState}>
      <AppFrame />
    </MergenProvider>
  );
}
