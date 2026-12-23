import {
  TESTNET,
  TESTNET_DEPLOYMENT,
  askToRunOrder,
  createGuestKeys,
  createOrder,
  readOrders,
  resolvePhone,
  stopOrder,
} from "@mergenpay/sdk";

const { payer } = await createGuestKeys(TESTNET);
const { record } = await resolvePhone("+447700900100");
const xlm = TESTNET_DEPLOYMENT.assets.find((asset) => asset.code === "XLM");

// 5 XLM now, and again every week: four times in all.
const { id } = await createOrder({
  from: payer.publicKey(),
  signer: payer,
  identifier: record.identifier,
  mark: record.mark, // this person, whichever wallet they move the number to
  attester: record.attester, // whoever says that the number is theirs
  assetId: xlm.contractId,
  amount: "5",
  everySeconds: 7 * 86_400,
  times: 4,
  firstAt: 0, // 0 means now
  note: "Piano lesson",
});

// Nobody has to be online for the next ones: a payment that is due can be triggered by anybody,
// and goes to this person only. Here the number service does it.
console.log("Paid the first:", await askToRunOrder({ id }));

const [order] = await readOrders({ from: payer.publicKey() });
console.log(`${order.left} to go, the next on ${new Date(order.nextAt * 1000).toDateString()}`);

// The payer can end it at any moment. Until then the money stays in their own wallet.
await stopOrder({ id, from: payer.publicKey(), signer: payer });
console.log("Stopped. Orders left:", (await readOrders({ from: payer.publicKey() })).length);
