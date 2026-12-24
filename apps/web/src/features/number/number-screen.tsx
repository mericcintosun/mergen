/**
 * My number. One of five screens, by where the person is: setting up, coming back, saying which
 * number is theirs, the number at work, or the number turned off.
 */
import { useEffect, useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { Mine } from "@/state/machine";
import { useMergen } from "@/state/store";
import { SetupScreen } from "../onboarding/setup-screen";
import { WelcomeBack } from "../onboarding/welcome-back";
import { WhichNumber } from "../onboarding/which-number";
import { NumberHome } from "./number-home";
import { NumberOff } from "./number-off";

/**
 * When a step is done its screen goes, and with it the button that was pressed. The keyboard's
 * place would then be the top of the page. The heading of the new screen takes it instead: a
 * screen reader says where the person is, and the next Tab goes on from there.
 */
function Title({ children }: { children: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (document.activeElement === document.body) heading.current?.focus({ preventScroll: true });
  }, []);
  return (
    <h1 ref={heading} tabIndex={-1} className="sr-only">
      {children}
    </h1>
  );
}

/** Which of the five screens it is. Setting up begins and goes on in the same one. */
function screenOf({ kind }: Mine): string {
  if (kind === "start") return "setup";
  return kind === "keeping" || kind === "moving" || kind === "unlinking" ? "linked" : kind;
}

/**
 * The next screen starts at its top. The one before it may have been scrolled down to the button
 * that was pressed, and the number would then come up somewhere above. It happens before the
 * screen is drawn, and before anything on it asks where the page is (features/guide).
 */
function useTopOf(screen: string) {
  const shown = useRef(screen);
  useLayoutEffect(() => {
    if (shown.current === screen) return;
    shown.current = screen;
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [screen]);
}

export default function NumberScreen() {
  const { t } = useTranslation();
  const { state } = useMergen();
  useTopOf(screenOf(state.mine));
  switch (state.mine.kind) {
    case "start":
    case "setup":
      return <SetupScreen />;
    case "locked":
      return <WelcomeBack />;
    case "recall":
      return <WhichNumber />;
    case "unlinked":
      return (
        <>
          <Title key="off">{t("number.title")}</Title>
          <NumberOff />
        </>
      );
    default:
      return (
        <>
          <Title key="home">{t("number.title")}</Title>
          <NumberHome />
        </>
      );
  }
}
