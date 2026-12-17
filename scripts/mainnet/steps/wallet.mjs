// Step 6: an ordinary Stellar wallet pays the number. Nothing of ours takes part in it except
// the host, which tells the wallet the address.

import { fund } from "../../lib/settings.mjs";
import { stellar } from "../../lib/stellar.mjs";
import { addressOf } from "../host.mjs";
import { NUMBER } from "../profile.mjs";
import { pause, say, stop } from "../session.mjs";
import { addressesOf } from "../vault.mjs";
import { askHost } from "./host.mjs";

const { Asset, Keypair, Operation } = stellar;
const PAYMENTS = ["payment", "path_payment_strict_send", "path_payment_strict_receive"];
/** New accounts on the main network get unasked crumbs with adverts. Those do not count. */
const AT_LEAST = 1;
const ONE_HOUR = 60 * 60_000;

/** In a rehearsal: a new wallet asks the host for the address and pays what it answers. */
async function playTheWallet(session) {
  const wallet = Keypair.random();
  await fund(wallet.publicKey());
  const { account, problem } = await askHost(session, NUMBER);
  if (!account) stop(`the host named no address: ${problem ?? "the number is not linked"}.`);
  const pay = Operation.payment({ destination: account, asset: Asset.native(), amount: "5" });
  await session.ledger.send(wallet, [pay], 0.1);
}

/** The first payment that our linked wallet got from somebody else since the link, or null. */
async function paymentFromOutside({ ledger, state, vault }) {
  const { owner, linkedAt } = state.sample;
  const ours = Object.values(addressesOf(vault));
  const page = await ledger.horizon.payments().forAccount(owner).order("desc").limit(50).call();
  const found = page.records.findLast(
    (p) =>
      PAYMENTS.includes(p.type) &&
      p.to === owner &&
      !ours.includes(p.from) &&
      Number(p.amount) >= AT_LEAST &&
      Date.parse(p.created_at) >= Date.parse(linkedAt),
  );
  if (!found) return null;
  // Who paid is nobody's business here, although the transaction itself is public.
  const { transaction_hash: hash, amount, created_at: at } = found;
  return { hash, amount, asset: found.asset_type === "native" ? "XLM" : found.asset_code, at };
}

export async function waitForWallet(session) {
  if (session.profile.friendbotUrl) {
    say("\nStep 6 of 7: a wallet pays the number (the rehearsal plays the wallet)");
    await playTheWallet(session);
  } else {
    say(
      "\nStep 6 of 7: pay the number from your own wallet",
      "  Open your Stellar wallet (Varial, formerly Freighter, for example), on the MAIN network.",
      "  Send 5 XLM, and type this as the recipient:",
      "",
      `      ${addressOf(NUMBER, session.state.host.domain)}`,
      "",
      "  The wallet looks the number up and shows the address it found. No memo is needed.",
      "  Leave this open: it goes on when the payment arrives. (Ctrl C stops it; run it again later.)",
    );
  }
  const start = Date.now();
  for (;;) {
    const payment = await paymentFromOutside(session).catch(() => null);
    if (payment) {
      await session.save({ walletPayment: payment });
      say(`  It arrived: ${Number(payment.amount)} ${payment.asset}. ${session.tx(payment.hash)}`);
      return;
    }
    if (Date.now() - start > ONE_HOUR)
      stop("no payment in an hour. Run `pnpm mainnet` again later.");
    await pause(4_000);
  }
}
