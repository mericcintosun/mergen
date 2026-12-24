/**
 * The landing page: one idea per section, plain words, and the product's own parts as the
 * pictures. The words are in src/i18n, one file per language.
 *
 * The story: people change wallets, and others keep paying the old address. A number stays, a
 * payer sees whose it is, and for somebody's own number nobody has to take our word.
 * After what it does and how it differs, the facts from Stellar's main network say that it does
 * it with real money too. Three examples show where it can go next, two of them with other
 * companies, on the test network and not in the app yet, and the quiet end of the page follows.
 */
import { ChangeWallets } from "./change-wallets";
import { Compare } from "./compare";
import { Closing, Developers, Privacy } from "./ending";
import { Film } from "./film";
import { Hero } from "./hero";
import { MainNetwork } from "./main-network";
import { OwnNumber } from "./own-number";
import { PartnerExamples } from "./partner-examples";
import { SamePerson } from "./same-person";
import { SetOnce } from "./set-once";

export default function LandingPage() {
  return (
    <>
      <Hero />
      <Film />
      <ChangeWallets />
      <SamePerson />
      <OwnNumber />
      <SetOnce />
      <Compare />
      <MainNetwork />
      <PartnerExamples />
      <Privacy />
      <Developers />
      <Closing />
    </>
  );
}
