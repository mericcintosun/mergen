/**
 * The landing page: one idea per section, plain words, and the product's own parts as the
 * pictures. The words are in src/i18n, one file per language.
 *
 * The story: people change wallets, and others keep paying the old address. A number stays.
 * After what it does and how it differs, the facts from Stellar's main network say that it does
 * it with real money too, and the quiet end of the page follows.
 */
import { ChangeWallets } from "./change-wallets";
import { Compare } from "./compare";
import { Closing, Developers, Privacy } from "./ending";
import { Film } from "./film";
import { Hero } from "./hero";
import { MainNetwork } from "./main-network";
import { SamePerson } from "./same-person";
import { SetOnce } from "./set-once";

export default function LandingPage() {
  return (
    <>
      <Hero />
      <Film />
      <ChangeWallets />
      <SamePerson />
      <SetOnce />
      <Compare />
      <MainNetwork />
      <Privacy />
      <Developers />
      <Closing />
    </>
  );
}
