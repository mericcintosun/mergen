/**
 * My number. One of five screens, by where the person is: setting up, coming back, saying which
 * number is theirs, the number at work, or the number turned off.
 */
import { useTranslation } from "react-i18next";
import { useMergen } from "@/state/store";
import { SetupScreen } from "../onboarding/setup-screen";
import { WelcomeBack } from "../onboarding/welcome-back";
import { WhichNumber } from "../onboarding/which-number";
import { NumberHome } from "./number-home";
import { NumberOff } from "./number-off";

export default function NumberScreen() {
  const { t } = useTranslation();
  const { state } = useMergen();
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
          <h1 className="sr-only">{t("number.title")}</h1>
          <NumberOff />
        </>
      );
    default:
      return (
        <>
          <h1 className="sr-only">{t("number.title")}</h1>
          <NumberHome />
        </>
      );
  }
}
