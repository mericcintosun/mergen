// Step 7: what Mergen promises, shown with real money. A person moves a number to another wallet
// and then unlinks it. Each time a payment that was signed before is sent after, and Stellar
// refuses it: the pay contract reads the number again inside the payment.

import { REFUSED, moveNumber, paymentTo, readPrice, unlinkNumber } from "../../lib/contracts.mjs";
import { PROOF_NUMBER } from "../profile.mjs";
import { say, stop } from "../session.mjs";
import { findNumber, identifierOf, link, openAccounts } from "./link.mjs";

const ONE_XLM = 10_000_000n;
const NOTE = "Lunch, thanks";
/** The most that one call may cost, in XLM. */
const CALL_CAP = 0.3;
/** The rate may be off by this much, in hundredths of a percent, before Stellar refuses. */
const MAX_OFF_BPS = 200;

/** An earlier run may have stopped half way: whichever of our wallets has the number lets go. */
async function startClean(session, identifier) {
  const { ledger, state, vault } = session;
  const record = await findNumber(session, identifier);
  if (!record) return;
  const owner = [vault.owner, vault.secondWallet].find((key) => key.publicKey() === record.owner);
  if (!owner) stop("the number of the proof leads to a wallet that is not ours.");
  say("  Unlinking the second number first: an earlier run stopped half way…");
  const attester = vault.attester.publicKey();
  const { hash } = await unlinkNumber(ledger, state, {
    attester,
    owner,
    identifier,
    cap: CALL_CAP,
  });
  await session.record(`unlink ${PROOF_NUMBER} (from an earlier run)`, hash);
}

export async function proveIt(session) {
  const { core, ledger, profile, state, vault } = session;
  await session.agree(
    `Step 7 of 7: the proof, on ${profile.title}`,
    [
      `Links a second made-up number, ${core.formatGrouped(PROOF_NUMBER)}, and pays it 1 XLM with a note.`,
      "Signs another payment and keeps it, moves the number to another wallet of ours, and sends",
      "the kept payment: Stellar must refuse it. Then pays the number again: the new wallet gets it.",
      "Does the same around an unlink: a payment signed before must not pay after.",
    ],
    "about 0.1 XLM in fees; 2 XLM go into a new account of ours, and the payments stay with us",
  );
  await openAccounts(session, ["owner", "secondWallet"]);
  const attester = vault.attester.publicKey();
  const identifier = identifierOf(session, PROOF_NUMBER);
  await startClean(session, identifier);

  /** A payment of 1 XLM from the bank to the number, signed and not sent yet. */
  const signPayment = async (to, worth) => {
    const from = vault.bank.publicKey();
    const payment = { from, to: to.publicKey(), attester, identifier, amount: ONE_XLM };
    const operation = paymentTo(state, { ...payment, note: NOTE, worth });
    return ledger.sign(vault.bank, [operation], CALL_CAP, { seconds: 600 });
  };
  const pay = async (what, payment) => {
    const { hash } = await ledger.submit(payment);
    await session.record(what, hash);
    return hash;
  };
  /** Sends a payment that a ledger must take and fail, for this reason. Then nothing has moved. */
  const mustFail = async (what, payment, reason) => {
    const hash = await ledger.submit(payment).then(
      () => null,
      (err) => err.hash,
    );
    if (!hash) stop(`the ${what} must fail on the ledger, and it did not.`);
    await session.record(`${what}: refused`, hash);
    const code = await ledger.refusalOf(payment);
    if (code !== reason) stop(`it failed for another reason than expected (${code}).`);
    return hash;
  };

  say("  Linking the second number…");
  const linked = await link(session, PROOF_NUMBER, vault.owner, 1);
  const { mark } = linked.record;
  say("  Paying it 1 XLM, and telling Stellar what that is worth…");
  const price = await readPrice(ledger, state.oracle.prices, "XLM");
  const worth = { dollars: price.dollars(ONE_XLM), maxOffBps: MAX_OFF_BPS };
  const paymentToFirst = await pay(
    "payment to the first wallet",
    await signPayment(vault.owner, worth),
  );

  say("  Signing another payment and keeping it, then moving the number to another wallet…");
  const keptBeforeMove = await signPayment(vault.owner);
  const parties = { attester, from: vault.owner, to: vault.secondWallet, identifier };
  const move = await moveNumber(ledger, state, { ...parties, cap: CALL_CAP });
  await session.record(`move ${PROOF_NUMBER}`, move.hash);
  const moved = await findNumber(session, identifier);
  if (moved?.owner !== vault.secondWallet.publicKey()) stop("the number did not move.");
  if (moved.mark !== mark) stop("the pictures changed with the move, and they must not.");
  say("  Sending the payment that was signed before the move…");
  const refusedAfterMove = await mustFail(
    "payment signed before the move",
    keptBeforeMove,
    REFUSED.anotherWallet,
  );
  say("  Paying the number again…");
  const paymentToSecond = await pay(
    "payment to the second wallet",
    await signPayment(vault.secondWallet),
  );

  say("  Signing one more payment and keeping it, then unlinking the number…");
  const keptBeforeUnlink = await signPayment(vault.secondWallet);
  const unlinking = { attester, owner: vault.secondWallet, identifier, cap: CALL_CAP };
  const unlink = await unlinkNumber(ledger, state, unlinking);
  await session.record(`unlink ${PROOF_NUMBER}`, unlink.hash);
  if (await findNumber(session, identifier)) stop("the number is still linked.");
  say("  Sending the payment that was signed before the unlink…");
  const refusedAfterUnlink = await mustFail(
    "payment signed before the unlink",
    keptBeforeUnlink,
    REFUSED.notLinked,
  );

  await session.save({
    proof: {
      number: PROOF_NUMBER,
      identifier,
      note: NOTE,
      pictures: core.picturesInWords(mark),
      worth: `$${(Number(worth.dollars) / 1e7).toFixed(4)}`,
      link: linked.hash,
      paymentToFirst,
      move: move.hash,
      refusedAfterMove,
      paymentToSecond,
      unlink: unlink.hash,
      refusedAfterUnlink,
      at: new Date().toISOString(),
    },
  });
  say(
    "  Done. Both kept payments are on the ledger as failed, and they moved no money.",
    `  Before and after the move the number had the same pictures: ${session.state.proof.pictures}.`,
  );
}
