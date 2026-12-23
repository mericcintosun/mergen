/**
 * Makes an assistant on the test network: a key of its own, and a budget that the payer signs.
 *
 * The payer is either a new test wallet, made here, or a wallet of the person's own. That one
 * signs wherever it lives: this program shows the transaction and takes it back signed, and
 * never asks for a key.
 */
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import {
  MergenError,
  TESTNET,
  TESTNET_DEPLOYMENT,
  acceptWalletSignature,
  allowAssistant,
  createGuestKeys,
  fundAccount,
  picturesInWords,
  readBudget,
  resolvePhone,
  stopAssistant,
  vouchingFor,
  type TransactionSigner,
} from "@mergenpay/sdk";
import {
  hasAssistantFile,
  readAssistant,
  readPayerSecret,
  removeFiles,
  writeAssistant,
  writePayerSecret,
  type Person,
} from "./files";

export type SetupOptions = {
  folder: string;
  /** "Name=+447700900100", one for each person. */
  people: string[];
  /** The most in each period, as a decimal. */
  limit: string;
  periodDays: number;
  days: number;
  asset: string;
  /** The payer's own address, or undefined for a new test wallet. */
  from?: string;
};

export type Terminal = {
  say: (line: string) => void;
  ask: (question: string) => Promise<string>;
};

/** Something the person can read and act on, and no stack trace. */
export class SetupError extends Error {
  override readonly name = "SetupError";
}

const DAY = 86_400;

const NAME_LENGTH = 40;
const AMOUNT = /^\d+(\.\d{1,7})?$/;
/** The contract takes a budget of up to 160 days and ten people. */
const MOST_DAYS = 150;
const MOST_PEOPLE = 10;

/**
 * Refuses terms that Stellar would refuse, before a key or a wallet is made for them: "1e3" is
 * not an amount, and a period is a whole number of seconds, a minute at least. What was typed for
 * `--from` is never shown again: it could be a secret key.
 */
function checkTerms({ people, limit, periodDays, days, from }: SetupOptions): void {
  if (from !== undefined && !StrKey.isValidEd25519PublicKey(from)) {
    throw new SetupError(
      "--from takes the address of your wallet, which starts with G. Never type a secret key here: it starts with S and belongs in your wallet only.",
    );
  }
  if (people.length < 1 || people.length > MOST_PEOPLE) {
    throw new SetupError(`Name one to ${MOST_PEOPLE} people with --person.`);
  }
  if (!AMOUNT.test(limit) || !(Number(limit) > 0)) {
    throw new SetupError("--limit is an amount above zero, like 20 or 2.50.");
  }
  const seconds = (n: number) => Number.isInteger(n * DAY) && n * DAY >= 60;
  if (!seconds(periodDays) || !seconds(days) || days > MOST_DAYS) {
    throw new SetupError(
      `--period and --days are in days: a minute at least, and --days at most ${MOST_DAYS}.`,
    );
  }
}

/**
 * "Name=+447700900100" as a name and a number. The assistant tells people apart by their names
 * and reads them out, so each needs one of its own, on one line. This runs before anything is
 * made: a budget whose file cannot be read back could not be taken away again with `stop`.
 */
export function namedPeople(entries: string[]): { name: string; number: string }[] {
  const people = entries.map((entry) => {
    const cut = entry.lastIndexOf("=");
    const [name, number] = cut < 0 ? [entry, entry] : [entry.slice(0, cut), entry.slice(cut + 1)];
    return { name: name.trim(), number: number.trim() };
  });
  const seen = new Set<string>();
  for (const { name } of people) {
    // Control characters, a line break among them, do not belong in a name.
    const plain = [...name].every((letter) => letter.charCodeAt(0) >= 32 && letter !== "\u007f");
    if (name === "" || name.length > NAME_LENGTH || !plain) {
      throw new SetupError(
        `Every person needs a name of 1 to ${NAME_LENGTH} characters on one line, like --person "Sample=+447700900100".`,
      );
    }
    if (seen.has(name.toLowerCase())) {
      throw new SetupError(`Two people are called "${name}". Give each a name of their own.`);
    }
    seen.add(name.toLowerCase());
  }
  return people;
}

/**
 * The people, and who vouches for their numbers. A budget on Stellar goes by one attester's word,
 * and real and made-up numbers have different ones: a mix would pay only some of the people it
 * names. So it is refused here, before anything is made.
 *
 * Whose word that is, is worked out here from each number, by the rule that reads it. The budget
 * keeps it for months, and the assistant pays whoever that one names: no answer of a look-up may
 * say it.
 */
async function findPeople(
  entries: string[],
  terminal: Terminal,
): Promise<{ people: Person[]; attester: string | undefined }> {
  const people: Person[] = [];
  const attesters = new Set<string>();
  for (const { name, number } of namedPeople(entries)) {
    const found = await resolvePhone(number);
    if (found.status !== "found") {
      throw new SetupError(`${name}: this number cannot be paid (${found.status}).`);
    }
    const { identifier, mark } = found.record;
    terminal.say(`  ${name}: ${picturesInWords(mark)}`);
    people.push({ name, number: found.e164, identifier, mark });
    attesters.add(vouchingFor(found.e164, TESTNET_DEPLOYMENT).attester);
  }
  if (attesters.size > 1) {
    throw new SetupError(
      "Real and made-up phone numbers cannot share a budget. Make one for each: for the second, set MERGEN_ASSISTANT_DIR to another folder.",
    );
  }
  return { people, attester: [...attesters][0] };
}

/** For a file that is there and cannot be read: its budget may still be live on Stellar. */
const damaged = (folder: string) =>
  `The assistant's file in ${folder} cannot be read. Its budget may still be there, and payer.json next to it is the only key that can take it away. Put a copy of assistant.json back, or move the folder away to start again.`;

/** The person signs elsewhere: this shows the transaction and takes back the signed one. */
function signElsewhere(address: string, terminal: Terminal): TransactionSigner {
  return async (transaction) => {
    terminal.say("\nSign this transaction with your wallet, on the TEST network.");
    terminal.say("For example at https://lab.stellar.org/transaction/sign?network=testnet\n");
    terminal.say(transaction.toXDR());
    const signed = (await terminal.ask("\nPaste the signed transaction here: ")).trim();
    const verdict = acceptWalletSignature(transaction, signed, address);
    if (verdict !== "approved") throw new SetupError(NOT_SIGNED[verdict]);
    return transaction;
  };
}

/** What was pasted in place of the signed transaction, and what to do about it. */
const NOT_SIGNED = {
  changed: "That is not the transaction from above. Run this again and paste it once it is signed.",
  other_network:
    "That was signed for another network. Switch your wallet to the TEST network and run this again.",
  other_account:
    "Another wallet signed that. Run this again and sign with the wallet that the budget is from.",
  unsigned: "Nobody has signed that yet. Run this again and sign the transaction first.",
} as const;

/** The SDK calls every such answer "declined". The person is told what was wrong with theirs. */
const plainly = (err: unknown): unknown =>
  err instanceof MergenError && err.cause instanceof SetupError ? err.cause : err;

export async function setup(options: SetupOptions, terminal: Terminal): Promise<void> {
  if (await readAssistant(options.folder)) {
    throw new SetupError("There is an assistant already. Run `npx @mergenpay/mcp stop` first.");
  }
  // A new setup would write a new payer.json over the old one.
  if (await hasAssistantFile(options.folder)) throw new SetupError(damaged(options.folder));
  const asset = TESTNET_DEPLOYMENT.assets.find((a) => a.code === options.asset);
  if (!asset) throw new SetupError(`Unknown asset "${options.asset}".`);
  checkTerms(options);

  terminal.say("Looking the people up…");
  const { people, attester } = await findPeople(options.people, terminal);

  terminal.say("Making a key for the assistant…");
  const assistant = Keypair.random();
  if (!(await fundAccount({ ...TESTNET, address: assistant.publicKey() }))) {
    throw new SetupError("The test network gave no test money. Try again in a moment.");
  }

  let from = options.from;
  let signer: Keypair | TransactionSigner;
  if (from) {
    signer = signElsewhere(from, terminal);
  } else {
    terminal.say("Making a wallet with test money to pay from…");
    const dollars = asset.issuer === null ? undefined : asset;
    const { payer, dollars: got } = await createGuestKeys({ ...TESTNET, dollars });
    if (dollars && !got) throw new SetupError("Nobody sells test dollars now. Use --asset XLM.");
    from = payer.publicKey();
    signer = payer;
    await writePayerSecret(options.folder, payer.secret());
  }

  terminal.say("Writing the budget to Stellar…");
  const { id } = await allowAssistant({
    from,
    signer,
    spender: assistant.publicKey(),
    people,
    attester,
    assetId: asset.contractId,
    limit: options.limit,
    windowSeconds: options.periodDays * DAY,
    until: Math.floor(Date.now() / 1000) + options.days * DAY,
  }).catch((err: unknown) => {
    throw plainly(err);
  });
  await writeAssistant(options.folder, {
    network: "testnet",
    secret: assistant.secret(),
    budgetId: id,
    asset: asset.code,
    people,
  });
  const names = people.map((p) => p.name).join(", ");
  const period = options.periodDays === 1 ? "24 hours" : `${options.periodDays} days`;
  // What Stellar has now, and not what was asked for: the contract works the total out.
  const budget = await readBudget({ id }).catch(() => null);
  const inAll = budget ? ` and ${budget.total} ${asset.code} in all` : "";
  terminal.say(
    `\nDone. The assistant may pay ${names}: at most ${options.limit} ${asset.code} in any ${period}${inAll}, for ${options.days} days.`,
  );
}

/** Takes the budget away on Stellar and removes the files. */
export async function stop(folder: string, terminal: Terminal): Promise<void> {
  const file = await readAssistant(folder);
  if (!file) {
    throw new SetupError(
      (await hasAssistantFile(folder)) ? damaged(folder) : "There is no assistant here.",
    );
  }
  // Stellar knows whose budget it is, for as long as the budget is there. The key in this folder
  // counts only when it is that wallet's: a setup that never finished can have left another one.
  // After `--from` the person's own wallet signs, as it did for the setup.
  const budget = await readBudget({ id: file.budgetId });
  if (budget) {
    const { from } = budget;
    const secret = await readPayerSecret(folder);
    const payer = secret ? Keypair.fromSecret(secret) : null;
    const signer = payer?.publicKey() === from ? payer : signElsewhere(from, terminal);
    try {
      await stopAssistant({ id: file.budgetId, from, signer });
    } catch (err) {
      // It ran out by itself: there is nothing left to take away.
      if (!(err instanceof MergenError && err.reason === "stopped")) throw plainly(err);
    }
  }
  await removeFiles(folder);
  terminal.say("The budget is gone and the assistant's key with it.");
}
