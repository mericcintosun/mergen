// "One gift for each phone number": another contract that builds on the Mergen directory.
//
//   node claim.mjs
//
// It makes a test wallet, links a made-up number to it, claims the gift, and claims again. The
// second time Stellar refuses, although everything else is in order. The contract never sees
// a phone number. Its source is contracts/examples/one-per-number in the Mergen repository.

import { contract } from "@stellar/stellar-sdk";
import { TESTNET, TESTNET_DEPLOYMENT, claimDemoNumber, createGuestKeys } from "@mergenpay/sdk";

const { onePerNumber, rpcUrl, networkPassphrase, explorerUrl } = TESTNET_DEPLOYMENT;

console.log("Making a test wallet and linking a made-up number to it…");
const { owner } = await createGuestKeys({ ...TESTNET, ownerStartXlm: "10" });
const linked = await claimDemoNumber({ owner });
if (!linked.ok) throw new Error(`The number could not be linked: ${linked.error}`);
console.log(`${linked.number} leads to ${owner.publicKey()}`);

// The Stellar SDK reads the contract's interface from the network and makes the functions.
const gift = await contract.Client.from({
  contractId: onePerNumber,
  rpcUrl,
  networkPassphrase,
  publicKey: owner.publicKey(),
  ...contract.basicNodeSigner(owner, networkPassphrase),
});

/** Claims once and says what came of it. */
async function claim() {
  const call = await gift.claim({
    who: owner.publicKey(),
    identifier: Buffer.from(linked.record.identifier, "hex"),
  });
  if (call.result.isErr()) return `Refused: ${call.result.unwrapErr().message}`;
  const { sendTransactionResponse } = await call.signAndSend();
  return `Got it. ${explorerUrl}/tx/${sendTransactionResponse.hash}`;
}

console.log("First claim: ", await claim());
console.log("Second claim:", await claim());
