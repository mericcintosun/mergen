// The whole integration: one import, one call, and a dialog that shows who is being paid.
import { payPhoneNumber, picturesInWords, picturesOf } from "@mergenpay/sdk";
import { StellarWalletsKit } from "@creit.tech/stellar-wallets-kit/sdk";
import { Networks } from "@creit.tech/stellar-wallets-kit/types";
import { defaultModules } from "@creit.tech/stellar-wallets-kit/modules/utils";

StellarWalletsKit.init({ network: Networks.TESTNET, modules: defaultModules() });

const $ = (id) => document.getElementById(id);

// What to remember about people you have paid: not secret, and it lets you notice when a
// number has gone to somebody else. A real app keeps it with the contact.
const known = new Map();

/** Shows who it is and waits for a yes. The person being paid sees the same pictures. */
function confirm({ amount, asset, record, person, newWallet }) {
  $("sum").textContent = `You are about to pay ${amount} ${asset} to`;
  $("pictures").textContent = picturesOf(record.mark)
    .map((picture) => picture.emoji)
    .join("");
  $("words").textContent = `${picturesInWords(record.mark)}. They see the same pictures: ask them.`;
  $("caution").textContent =
    person === "someone_else"
      ? "Careful: somebody else has this number now."
      : person === "moved"
        ? "The same person as last time. They moved to another wallet."
        : newWallet && person === "first_time"
          ? "This number came to this wallet less than 7 days ago."
          : "";
  return new Promise((resolve) => {
    // A dialog that is closed with Escape keeps the answer of the time before. Without this
    // line, an Escape after one "Pay them" would count as a yes.
    $("dialog").returnValue = "";
    $("dialog").addEventListener("close", () => resolve($("dialog").returnValue === "yes"), {
      once: true,
    });
    $("dialog").showModal();
  });
}

$("form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const { number, amount } = Object.fromEntries(new FormData(event.target));
  const say = (text) => ($("result").textContent = text);
  try {
    const { address } = await StellarWalletsKit.authModal();
    say("Looking the number up…");
    const result = await payPhoneNumber({
      number,
      amount,
      from: address,
      signTransaction: (xdr, options) => StellarWalletsKit.signTransaction(xdr, options),
      known: known.get(number),
      confirm,
    });
    if (result.status === "paid") {
      known.set(number, { mark: result.record.mark, owner: result.record.owner });
      say("Paid.");
      const link = document.createElement("a");
      link.href = result.explorerUrl;
      link.textContent = " See it on Stellar";
      $("result").append(link);
    } else if (result.status === "unknown") {
      say(`Sent, and not known yet how it ended: ${result.explorerUrl}`);
    } else {
      say(`Nothing was sent. ${result.message}`);
    }
  } catch {
    say("No wallet was chosen. Nothing was sent.");
  }
});
