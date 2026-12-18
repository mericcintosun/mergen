// Step 1: the keys of this deployment, on the maintainer's own machine.

import { say, stop } from "../session.mjs";
import { addressesOf, makeVault, vaultFile } from "../vault.mjs";

export async function makeKeys(session) {
  const { profile, core } = session;
  // New keys would take the place of the addresses that hold the money and the number, and
  // everything after this step would look done although nobody could sign for it.
  if (session.state.accounts) {
    stop(
      `${profile.stateFile} is of a launch whose keys are not in ${vaultFile(profile)}. ` +
        "Put the copy of that file from your password manager back there before you go on.",
    );
  }
  await session.agree(
    `Step 1 of 7: make the keys (${profile.title})`,
    [
      `Writes four new Stellar keys and the lookup secret to ${vaultFile(profile)}.`,
      "Only this user account can read that file. Nothing in it is printed or sent anywhere.",
      "Keep a copy of the file in your password manager: without it, the number can never be",
      "unlinked or moved by us again.",
    ],
    "nothing",
  );
  session.vault = await makeVault(profile, core.newLookupSecret);
  await session.save({ network: profile.network, accounts: addressesOf(session.vault) });
  say("  Done.");
}
