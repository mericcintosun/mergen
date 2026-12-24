// Somebody links their own phone number, and somebody else pays it.
//
//   node examples/real-number/link.mjs
//
// Nobody has to believe an app or a server that the number is theirs. Telegram signs who has it,
// the person's own device makes a proof about that, and a contract on Stellar checks both.
//
// Here the login is a pretend one and the number is made up, so this runs without a phone. The
// contract that it links with takes the pretend Telegram's word, whose key is public. The one of
// the public demo takes the real Telegram's, and nothing else is different.
//
// It runs in a checkout of this repository only, because the prover is not on npm yet. That is
// also why it takes the packages from their folders.

import {
  TESTNET,
  TESTNET_DEPLOYMENT,
  claimProvenNumber,
  createGuestKeys,
  payPhoneNumber,
  picturesInWords,
  revokeNumber,
  signWithKey,
  startNumberProof,
} from "../../packages/sdk/dist/index.js";
import { proveInNode } from "../../packages/telegram-proof/src/node.ts";
import { pretendLogin } from "../../packages/telegram-proof/src/pretend-telegram.ts";
import sandbox from "../../contracts/deployments/sandbox.json" with { type: "json" };

const { directory, pay, attester, telegram } = sandbox;
const deployment = {
  ...TESTNET_DEPLOYMENT,
  directory,
  pay,
  attester,
  telegram: { ...telegram, insteadOf: attester },
};

/** +1 212 555 01xx is a range for films and books. Nobody has such a number. */
const madeUp = () => `+121255501${String(Math.floor(100 * Math.random())).padStart(2, "0")}`;
let theirs = madeUp();

/** In a page this is a window of Telegram's. The person sees what is asked for, and agrees. */
const logIn = ({ clientId, nonce }) => pretendLogin({ number: theirs, nonce, app: clientId });

console.log("Making two wallets with free test money…");
const { owner, payer } = await createGuestKeys({ ...TESTNET, ownerStartXlm: "10" });

async function link() {
  // 1. The word for the login. It is made here, for this wallet alone, and nobody is asked for it.
  const { clientId, nonce, salt } = startNumberProof({ deployment, owner: owner.publicKey() });

  // 2. The person logs in. Telegram signs an answer with their number and that word in it.
  const idToken = await logIn({ clientId, nonce });

  // 3. Their device makes the proof, which takes some seconds, and their wallet links the number.
  const linked = await claimProvenNumber({
    deployment,
    owner,
    salt,
    idToken,
    makeProof: proveInNode, // in a page: browserProver().prove
    onNumber: (number) => console.log(`Making the proof that ${number} is theirs…`),
  });
  return linked;
}

// There are a hundred of these numbers for everybody who tries this, so one can be in use.
let linked = await link();
for (let tries = 1; !linked.ok && linked.error === "taken" && tries < 5; tries++) {
  console.log("Somebody else has that number right now. Another one:");
  theirs = madeUp();
  linked = await link();
}
if (!linked.ok) throw new Error(`The number was not linked: ${linked.error}`);

const { record } = linked;
console.log(`Linked until ${record.expiresAt.slice(0, 10)}: ${picturesInWords(record.mark)}`);
console.log(`Vouched for by the contract ${record.attester}`);

try {
  // 4. Whoever knows the number pays it, like any other.
  const paid = await payPhoneNumber({
    deployment,
    number: theirs,
    amount: "1",
    asset: "XLM",
    from: payer.publicKey(),
    signTransaction: signWithKey(payer),
    confirm: () => true,
  });
  console.log(paid.status, paid.explorerUrl ?? paid.message);
  if (paid.status !== "paid") process.exitCode = 1;
} finally {
  // The number is free again for the next run, whatever became of the payment. The contract that
  // vouches for it could not do this: it can link, and nothing else.
  const { identifier, attester: contract } = record;
  const off = await revokeNumber({ deployment, owner, identifier, attester: contract });
  if (off.ok) {
    console.log("Unlinked.");
  } else {
    console.error(`The number is still linked: ${off.error}`);
    process.exitCode = 1;
  }
}
