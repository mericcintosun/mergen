#!/usr/bin/env node
// Puts Mergen on Stellar's MAIN network, one step at a time, by hand.
//
// Run it yourself, in a terminal:
//
//   pnpm mainnet              shows where things stand and does the next step
//   pnpm mainnet status       only looks; changes nothing
//   pnpm mainnet close G…     when the demo is over: unlinks, and sends all the money left to G…
//   pnpm mainnet:rehearse     exactly the same steps on the test network, with test money
//
// Every step that spends money first says what it does and what it costs, and waits for you to
// type "yes". It needs a person at a terminal: an agent, a script or CI cannot spend with it.
//
// The steps, each in a file of steps/:
//   1. keys       makes the keys of this deployment, in ~/.mergen/mainnet on your machine
//   2. money      shows one address to send XLM to, and waits for it to arrive
//   3. contracts  puts the directory and the pay contract there: the same bytes as on testnet
//   4. link       links one made-up number, +44 7700 900 900, to a wallet of this deployment
//   5. host       gives https://mergenpay.vercel.app its settings and deploys it
//   6. wallet     waits while you pay the number from your own Stellar wallet
//   7. proof      links a second made-up number, pays it, moves it to another wallet, unlinks it,
//                 and shows that payments signed before the move and before the unlink fail
//
// What it writes: keys only to ~/.mergen (never printed, never in the repository), and public
// facts (addresses, transactions, dates) to contracts/deployments/mainnet.json.

import { closeDown } from "./close.mjs";
import { profileFor } from "./profile.mjs";
import { openSession, say, stop } from "./session.mjs";
import { showStatus } from "./status.mjs";
import { putContracts } from "./steps/contracts.mjs";
import { setUpHost } from "./steps/host.mjs";
import { makeKeys } from "./steps/keys.mjs";
import { linkOurNumber } from "./steps/link.mjs";
import { waitForMoney } from "./steps/money.mjs";
import { proveIt } from "./steps/proof.mjs";
import { waitForWallet } from "./steps/wallet.mjs";

const argv = process.argv.slice(2);
const assumeYes = argv.includes("--yes");
const profile = profileFor(argv.includes("--rehearse"));
const [command = "next", to] = argv.filter((a) => !a.startsWith("-"));
/** Anything else that starts with a dash. Left alone, a mistyped --rehearse would mean the main network. */
const unknownOption = argv.find((a) => a.startsWith("-") && a !== "--yes" && a !== "--rehearse");

/** The main network needs a person at a terminal. Looking at it does not. */
function needsAPerson() {
  if (profile.name !== "mainnet" || command === "status") return;
  if (assumeYes) stop("--yes works for the rehearsal only.");
  if (!process.stdin.isTTY || process.env.CI) {
    stop("the main network needs a person at a terminal. Open one and run `pnpm mainnet` there.");
  }
}

/** Every step that is still to do, in order. `save` changes the state, so it is read each time. */
async function next(session) {
  say(`Mergen on ${profile.title}`);
  if (!session.vault) await makeKeys(session);
  if (!session.state.proof) await waitForMoney(session);
  if (!session.state.deployedAt) await putContracts(session);
  if (!session.state.sample) await linkOurNumber(session);
  if (!session.state.host) await setUpHost(session);
  if (!session.state.walletPayment) await waitForWallet(session);
  if (!session.state.proof) await proveIt(session);
  say("\nEverything is done. `pnpm mainnet status` shows it all.");
}

const commands = {
  next,
  status: showStatus,
  close: (session) => closeDown(session, to),
};

try {
  if (unknownOption) {
    stop(`there is no option "${unknownOption}". The two there are: --rehearse and --yes.`);
  }
  needsAPerson();
  const run = commands[command];
  if (!run)
    stop(`there is no command called "${command}". See the top of scripts/mainnet/run.mjs.`);
  const session = await openSession(profile, { assumeYes });
  await session.ledger.checkNetwork();
  await run(session);
} catch (err) {
  console.error(`\nStopped: ${err?.message ?? err}`);
  process.exit(1);
}
