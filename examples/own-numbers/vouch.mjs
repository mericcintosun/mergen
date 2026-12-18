// An app that knows its users' phone numbers puts them into the same directory itself, with a
// key of its own. Nobody has to allow it. In a real app the first half runs on your server, and
// the second in the user's app and in the app of whoever pays them.

import { Keypair } from "@stellar/stellar-sdk";
import {
  TESTNET,
  TESTNET_DEPLOYMENT,
  createGuestKeys,
  fundAccount,
  linkNumber,
  payPhoneNumber,
  resolvePhone,
  signWithKey,
  vouchForNumber,
} from "@mergenpay/sdk";

// Your key. It signs vouchers and holds no money, but it needs an account on the network.
const attester = Keypair.random();
await fundAccount({ ...TESTNET, address: attester.publicKey() });

// The same contracts as everybody, with your word in the place of ours.
const deployment = { ...TESTNET_DEPLOYMENT, attester: attester.publicKey() };

// A user's wallet, and the number that you have checked is theirs.
const number = "+447700900321";
const { owner, payer } = await createGuestKeys(TESTNET);

// 1. Your server vouches: this number, this wallet, for 30 days.
const voucher = await vouchForNumber({
  attester,
  number,
  owner: owner.publicKey(),
  days: 30,
  deployment,
});

// 2. The user's wallet links the number. Only it can, and only with your voucher.
const linked = await linkNumber({ number, voucher, owner, deployment });
if (!linked.ok) throw new Error(`The number was not linked: ${linked.error}`);
console.log("Linked:", linked.number);

// 3. Whoever accepts your word can pay the number.
const paid = await payPhoneNumber({
  number,
  dollars: "2",
  asset: "XLM",
  from: payer.publicKey(),
  signTransaction: signWithKey(payer),
  confirm: () => true,
  deployment,
});
console.log(paid.status, paid.explorerUrl ?? paid.message);

// Everybody else does not see it: their app asks for the word of the demo's number service.
console.log("For others the number is:", (await resolvePhone(number)).status);
