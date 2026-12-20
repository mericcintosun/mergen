import {
  TESTNET,
  createGuestKeys,
  payPhoneNumber,
  picturesInWords,
  signWithKey,
} from "@mergenpay/sdk";

// A new wallet with free test money. In your app, this is the wallet of the person who pays.
const { payer } = await createGuestKeys(TESTNET);

const result = await payPhoneNumber({
  number: "+447700900100",
  dollars: "1",
  asset: "XLM",
  note: "Hello",
  from: payer.publicKey(),
  signTransaction: signWithKey(payer),
  confirm: ({ amount, asset, record }) => {
    console.log(`${amount} ${asset} to ${picturesInWords(record.mark)}`);
    return true; // ask the person here
  },
});
console.log(result.status, result.status === "not_paid" ? result.message : result.explorerUrl);
