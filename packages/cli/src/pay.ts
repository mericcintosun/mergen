/** `mergen pay`: pays a number on the test network. */
import { Keypair } from "@stellar/stellar-sdk";
import {
  TESTNET,
  TESTNET_DEPLOYMENT,
  createGuestKeys,
  payPhoneNumber,
  signWithKey,
  type PaymentPreview,
  type PayResult,
} from "@mergenpay/sdk";
import type { Command } from "./args";
import { picturesLine } from "./find";
import type { RunDeps } from "./run";

/** A new wallet with free test money. Its key lives in this process and is gone afterwards. */
async function testWallet(deps: RunDeps): Promise<Keypair> {
  deps.note("Making a wallet with free test money…");
  const dollars = TESTNET_DEPLOYMENT.assets.find((asset) => asset.issuer !== null);
  const { payer } = await createGuestKeys({ ...TESTNET, dollars });
  return payer;
}

function payerFrom(deps: RunDeps): Keypair | null {
  try {
    return Keypair.fromSecret(deps.env.MERGEN_SECRET ?? "");
  } catch {
    return null;
  }
}

const SAY: Record<PaymentPreview["person"], string> = {
  first_time: "You have not paid this person from here before.",
  same: "The same person as last time.",
  moved: "The same person as last time, in a new wallet.",
  someone_else: "Careful: somebody else has this number now.",
};

async function ask(preview: PaymentPreview, command: Command, deps: RunDeps): Promise<boolean> {
  deps.note(`${preview.amount} ${preview.asset} to ${picturesLine(preview.record.mark)}`);
  deps.note(SAY[preview.person]);
  if (preview.newWallet) deps.note("The number came to this wallet less than 7 days ago.");
  if (command.yes) return true;
  return /^y(es)?$/i.test((await deps.ask("Pay? (yes/no) ")).trim());
}

const EXIT: Record<PayResult["status"], number> = { paid: 0, not_paid: 1, unknown: 3 };
type NotPaid = Extract<PayResult, { status: "not_paid" }>;
/**
 * Nothing was sent, for a reason that has an exit code of its own, the same as in `find`: 2 when
 * the line cannot work, 3 when nobody could be asked, so that a script can tell "try again
 * later" from "nobody to pay".
 */
const NOT_PAID_EXIT: Partial<Record<NotPaid["reason"], number>> = {
  invalid_number: 2,
  invalid_amount: 2,
  note_too_long: 2,
  unknown_asset: 2,
  rate_limited: 3,
  unavailable: 3,
};
const exitOf = (result: PayResult): number =>
  result.status === "not_paid" ? (NOT_PAID_EXIT[result.reason] ?? 1) : EXIT[result.status];

/** Stops before anything was looked up, in the form the result would have been printed in. */
function stopped(command: Command, deps: RunDeps, reason: string, message: string): number {
  deps.out(
    command.json ? JSON.stringify({ status: "not_paid", reason, message }, null, 2) : message,
  );
  return 2;
}

function describe(result: PayResult): string[] {
  switch (result.status) {
    case "paid":
      return ["Paid. Stellar checked the link again inside the payment.", result.explorerUrl];
    case "not_paid":
      // "failed": a ledger took the payment and refused it, so the fee is gone.
      return [`${result.reason === "failed" ? "Not paid" : "Nothing was sent"}. ${result.message}`];
    case "unknown":
      return ["The payment was sent, and it is not known how it ended.", result.explorerUrl];
  }
}

export async function pay(command: Command, deps: RunDeps): Promise<number> {
  if (command.services) {
    const message = "pay works with the public demo only. Leave out --local and --attester.";
    return stopped(command, deps, "find_only", message);
  }
  const payer = command.testWallet ? await testWallet(deps).catch(() => null) : payerFrom(deps);
  if (!payer) {
    return command.testWallet
      ? stopped(
          command,
          deps,
          "no_test_money",
          "The test network gave no test money. Try again in a moment.",
        )
      : stopped(
          command,
          deps,
          "no_payer",
          "No payer. Use --test-wallet, or put a test network key into MERGEN_SECRET.",
        );
  }
  const { amount, dollars, asset, note } = command;
  const result = await payPhoneNumber({
    number: command.number,
    ...(dollars ? { dollars: amount } : { amount }),
    asset,
    note,
    from: payer.publicKey(),
    signTransaction: signWithKey(payer),
    confirm: (preview) => ask(preview, command, deps),
  });
  if (command.json) deps.out(JSON.stringify(result, null, 2));
  else for (const line of describe(result)) deps.out(line);
  return exitOf(result);
}
