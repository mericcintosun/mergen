/**
 * The app layout for /app (My number), /app/pay (Pay) and /app/activity (Activity).
 *
 * It owns everything the tabs share, so state survives switching between
 * them: the in-memory state provider, the header bar (the logo, the language, the light and
 * dark switch and one menu), the tab nav, the payment tray and the ⌘K menu.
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
import {
  AppShell,
  BrandLink,
  HeaderBar,
  LanguageSwitch,
  SegmentedNav,
  ThemeToggle,
} from "@/components/brand";
import { enter } from "@/lib/motion";
import { isChanging, isOn, isSending, type Tab } from "@/state/machine";
import { startingState } from "@/state/start";
import { MergenProvider, useMergen } from "@/state/store";
import { AppCommands } from "@/features/shell/app-commands";
import { AppMenu } from "@/features/shell/app-menu";
import { StartOverConfirm } from "@/features/shell/start-over-confirm";
import { useArrivalToast } from "@/features/shell/use-arrival-toast";
import { useWarmUp } from "@/features/shell/use-warm-up";
import { PayTray } from "@/features/pay/pay-tray";

/** The router's name for the page a visit started on. */
const FIRST_PAGE = "default";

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
  const sending = isSending(state);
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

/** Everything but the state, which a test brings along (app-layout.test.tsx). */
export function AppFrame() {
  const { t } = useTranslation();
  const { state, actions } = useMergen();
  const { pathname, key } = useLocation();
  const navigate = useNavigate();
  const [commandsOpen, setCommandsOpen] = useState(false);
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

  const { mine } = state;
  const sending = isSending(state);
  // There is something to start over from: a number, a list of activity, or another tab.
  const canStartOver =
    !sending &&
    !isChanging(mine) &&
    (mine.kind !== "start" || state.tab !== "mine" || state.activity.length > 0);
  // A number that is still on is worth a question: it cannot be turned off here afterwards.
  const startOver = () => (isOn(mine, Date.now()) ? setStartOverOpen(true) : actions.startOver());
  // Until there is a number the first screen is all there is to do: no tabs, and more room.
  const first = state.tab === "mine" && ["start", "setup", "locked", "recall"].includes(mine.kind);
  const layout = first ? "first" : state.tab === "mine" ? "wide" : "narrow";

  return (
    <AppShell
      header={
        <HeaderBar
          brand={<BrandLink label={t("shell.home")} />}
          actions={
            <>
              <LanguageSwitch />
              <ThemeToggle />
              <AppMenu onStartOver={startOver} canStartOver={canStartOver} />
            </>
          }
        />
      }
      layout={layout}
    >
      {!first && (
        <SegmentedNav
          aria-label={t("shell.tabs.label")}
          layoutId="app-tab"
          disabled={sending}
          className="mx-auto mb-5 w-full max-w-[440px] lg:mb-8"
          items={[
            { to: PATHS.mine, label: t("shell.tabs.mine"), end: true },
            { to: PATHS.pay, label: t("shell.tabs.pay") },
            { to: PATHS.activity, label: t("shell.tabs.activity") },
          ]}
        />
      )}

      {/* A short crossfade between tabs; the header and nav stay put. The first page of a visit
          is on screen before this runs (src/prerender.tsx), so it does not fade in again. */}
      <m.div
        key={pathname}
        initial={key === FIRST_PAGE ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0, transition: enter }}
      >
        <Outlet />
      </m.div>

      <PayTray />
      <AppCommands
        open={commandsOpen}
        onOpenChange={setCommandsOpen}
        onStartOver={startOver}
        canStartOver={canStartOver}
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
  const [initialState] = useState(() => startingState(tabOf(pathname)));
  return (
    <MergenProvider initialState={initialState}>
      <AppFrame />
    </MergenProvider>
  );
}
