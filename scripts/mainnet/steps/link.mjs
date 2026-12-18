// Step 4: one made-up number is linked to a wallet of this deployment, the way the app links
// one: the attester approves the link and the wallet sends it. Both keys are on this machine.

import { linkNumber, readRecord } from "../../lib/contracts.mjs";
import { stellar } from "../../lib/stellar.mjs";
import { NUMBER } from "../profile.mjs";
import { isoDate, say, short, stop } from "../session.mjs";
import { START } from "./money.mjs";

const { Operation } = stellar;
/**
 * The most that one link may cost, in XLM. Nearly all of it is the storage of the record, which
 * is paid by the day: 90 days were 0.61 XLM on the test network on 19 December 2026.
 */
const LINK_CAP = 1;

/** What stands for a number in the directory. Only who has the lookup secret can tell. */
export function identifierOf({ core, vault }, number) {
  const key = core.lookupKeyFromHex(vault.lookupSecret, vault.lookupKeyVersion);
  return core.identifierForNumber(number, key.secretKey, key.keyVersion, "bls");
}

/** The record of a number in our directory while it is live, or null. */
export async function findNumber({ ledger, state, vault }, identifier) {
  const record = await readRecord(ledger, state, identifier, vault.attester.publicKey());
  return record && record.expiresAt > Date.now() / 1000 ? record : null;
}

/** Creates those of our accounts that are not on the network yet, with money from the bank. */
export async function openAccounts(session, names) {
  const { ledger, vault } = session;
  const missing = [];
  for (const name of names) {
    const destination = vault[name].publicKey();
    if ((await ledger.balance(destination)) !== null) continue;
    missing.push(Operation.createAccount({ destination, startingBalance: START[name] }));
  }
  if (missing.length === 0) return;
  say(missing.length === 1 ? "  Creating one account…" : `  Creating ${missing.length} accounts…`);
  const { hash } = await ledger.send(vault.bank, missing, 0.1);
  await session.record("create accounts of this deployment", hash);
}

/** Links `number` to one of our wallets for `days`. Returns the record and the transaction. */
export async function link(session, number, owner, days) {
  const { ledger, state, vault } = session;
  const identifier = identifierOf(session, number);
  const { attester } = vault;
  const how = { attester, owner, identifier, days, cap: LINK_CAP };
  const { hash } = await linkNumber(ledger, state, how);
  await session.record(`link ${number}`, hash);
  const record = await findNumber(session, identifier);
  if (record?.owner !== owner.publicKey()) stop("the link was sent, but it cannot be read back.");
  return { identifier, record, hash };
}

export async function linkOurNumber(session) {
  const { core, profile, vault } = session;
  const owner = vault.owner.publicKey();
  const number = core.formatGrouped(NUMBER);
  const opening = (Number(START.attester) + Number(START.owner)).toFixed(1);
  await session.agree(
    `Step 4 of 7: link ${number}, on ${profile.title}`,
    [
      "This number is made up (a range reserved for fiction), so it is nobody's real number.",
      `It leads to a wallet of this deployment, ${short(owner)}, for ${profile.linkDays} days.`,
      "The link is approved by our own vouching key, which stays on this machine.",
    ],
    `${opening} XLM go into two new accounts of ours; the link takes about 0.1 XLM of it on the main network, and never more than ${LINK_CAP}`,
  );
  await openAccounts(session, ["attester", "owner"]);

  // An earlier run may have stopped right after the link.
  const identifier = identifierOf(session, NUMBER);
  let record = await findNumber(session, identifier);
  let tx = session.state.transactions.findLast(({ what }) => what === `link ${NUMBER}`)?.hash;
  if (!record) {
    say("  Linking…");
    ({ record, hash: tx } = await link(session, NUMBER, vault.owner, profile.linkDays));
  }
  if (record.owner !== owner) stop("the number leads to another wallet already.");
  const pictures = core.picturesInWords(record.mark);
  const expiresAt = isoDate(record.expiresAt);
  const linkedAt = isoDate(record.ownerSince);
  await session.save({
    sample: { number: NUMBER, owner, tx, identifier, pictures, linkedAt, expiresAt },
  });
  say(
    `  Done: ${number} is linked until ${expiresAt.slice(0, 10)}.`,
    `  Stellar drew these pictures for its owner: ${pictures}.`,
  );
}
