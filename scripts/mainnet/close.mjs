// `pnpm mainnet close G…`: the end of a deployment. It unlinks the number and sends everything
// that is left in our accounts to one address. The contracts stay: nobody can delete them.

import { unlinkNumber } from "../lib/contracts.mjs";
import { stellar } from "../lib/stellar.mjs";
import { say, short, stop } from "./session.mjs";
import { findNumber } from "./steps/link.mjs";

const { Asset, Operation, StrKey } = stellar;

/** Everything in one account, as one transaction: its empty lines go, then the account itself. */
async function emptyInto(session, key, destination) {
  const { ledger } = session;
  const address = key.publicKey();
  if ((await ledger.balance(address)) === null) return;
  const { balances } = await ledger.horizon.loadAccount(address);
  const operations = [];
  for (const { asset_type: type, asset_code: code, asset_issuer: issuer, balance } of balances) {
    if (type === "native") continue;
    if (Number(balance) > 0)
      stop(`${short(address)} still holds ${balance} ${code}: move it first.`);
    operations.push(Operation.changeTrust({ asset: new Asset(code, issuer), limit: "0" }));
  }
  operations.push(Operation.accountMerge({ destination }));
  const { hash } = await ledger.send(key, operations, 0.1);
  say(`  ${short(address)} is closed, and its money is on its way: ${session.tx(hash)}`);
}

export async function closeDown(session, destination) {
  const { core, ledger, profile, state, vault } = session;
  if (!vault) stop("there are no keys here to close with.");
  if (!StrKey.isValidEd25519PublicKey(destination ?? "")) {
    stop("say where the money goes: `pnpm mainnet close G…`.");
  }
  if (Object.values(state.accounts).includes(destination)) stop("that is one of our own accounts.");
  if ((await ledger.balance(destination)) === null) {
    stop("that account does not exist on this network.");
  }
  const unlinks = state.sample ? [`Unlinks ${core.formatGrouped(state.sample.number)}.`] : [];
  await session.agree(
    `Close this deployment on ${profile.title}`,
    [
      ...unlinks,
      `Sends everything left in our accounts to ${destination}.`,
      "That has to be a wallet of your own. An exchange would not know whose money it is:",
      "this sends no memo.",
      "The contracts stay on the network; nobody can delete them. The keys stay in the file.",
    ],
    "less than 0.05 XLM",
  );
  if (state.sample && (await findNumber(session, state.sample.identifier))) {
    const attester = vault.attester.publicKey();
    const { identifier } = state.sample;
    const owner = vault.owner;
    await unlinkNumber(ledger, state, { attester, owner, identifier, cap: 0.3 });
    say("  Unlinked.");
  }
  for (const key of [vault.owner, vault.secondWallet, vault.attester, vault.bank]) {
    await emptyInto(session, key, destination);
  }
}
