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
    const asset = new Asset(code, issuer);
    if (Number(balance) > 0) {
      // Anybody can send dollars to the linked wallet, whose address is public, and step 6 can
      // be paid in dollars too. They go where the XLM goes, if that wallet can hold them.
      const there = await ledger.horizon.loadAccount(destination);
      const line = there.balances.find((b) => b.asset_code === code && b.asset_issuer === issuer);
      if (!line) {
        stop(
          `${short(address)} holds ${balance} ${code}, and ${short(destination)} cannot receive ${code} yet. ` +
            `Add ${code} to that wallet (its issuer is ${issuer}), then run this again.`,
        );
      }
      operations.push(Operation.payment({ destination, asset, amount: balance }));
    }
    operations.push(Operation.changeTrust({ asset, limit: "0" }));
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
  // How an exchange marks the one account all its customers pay into (SEP-29). This sends no
  // memo, so the money would arrive there and nobody would know that it is yours.
  const { data_attr: data } = await ledger.horizon.loadAccount(destination);
  if (data?.["config.memo_required"] === "MQ==") {
    stop(
      "that account asks for a memo with every payment, as the deposit address of an exchange " +
        "does. This sends none, so the money would not reach you. Name a wallet of your own.",
    );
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
