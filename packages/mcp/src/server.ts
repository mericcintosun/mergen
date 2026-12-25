/**
 * The four things the assistant can do. Each answers in plain sentences, because a model reads
 * them, with the same facts as data next to it.
 *
 * Nothing here decides how much may be spent or on whom: the mandate contract does, on Stellar,
 * from the rule the payer signed. The checks in this file only save a useless transaction and
 * give a better sentence.
 */
import { Keypair } from "@stellar/stellar-sdk";
import {
  MergenError,
  TESTNET_DEPLOYMENT,
  checkPerson,
  explorerUrl,
  leftInBudget,
  picturesInWords,
  readBudget,
  resolvePhone,
  spendAsAssistant,
  type AssistantBudget,
  type Deployment,
} from "@mergenpay/sdk";
import { McpServer, type CallToolResult } from "@modelcontextprotocol/server";
import * as z from "zod";
import type { AssistantFile, Person } from "./files";
import { paymentStatus } from "./status";
import { VERSION } from "./version";

const INSTRUCTIONS = `Pays people by phone number on Stellar's TEST network, with test money.
The payer gave this assistant a budget: a few people, a limit for each period, and an end date. Stellar enforces it.
Before the first payment to someone, use find_person and tell the user the three pictures, so that they can check them with that person.
Pay only when the user has asked for this payment. If a payment's outcome is unknown, or a call to pay_person failed without an answer, use payment_status and do not pay again.`;

/** Reads what `setup` wrote. Every call asks again, so a setup made after the start counts. */
export type ReadAssistant = () => Promise<AssistantFile | null>;

/**
 * How long pay_person waits for Stellar before it answers "not known yet". An MCP host waits
 * about a minute for a tool. An answer that comes later is lost: the model then sees a failure
 * without a hash, and pays again.
 */
const ANSWER_WITHIN_MS = 40_000;
/**
 * After this long a payment that never answered is not waited for any more. By then a ledger has
 * taken it or none can: the assistant's payments can be taken for a minute and a half.
 */
const GIVE_UP_AFTER_MS = 5 * 60_000;

/** How a payment ended, or that nobody knows yet. */
type Ending =
  | { status: "paid"; hash: string }
  | { status: "unknown"; hash: string }
  | { status: "not_paid"; text: string; reason: string }
  | { status: "broke"; error: unknown };

/** A payment whose end the model has not been told: "1.5 USDC to Ada". */
type Open = { what: string; ending: Ending | null; since: number };

const NOT_SET_UP =
  'This assistant has no budget yet. The person who pays makes one in a terminal: npx @mergenpay/mcp setup --person "Sample=+447700900100"';

const answer = (text: string, data: Record<string, unknown>): CallToolResult => ({
  content: [{ type: "text", text }],
  structuredContent: data,
});
/**
 * No payment was made. The model sees this as an error and can tell the user why. "failed": a
 * ledger took the payment and refused it, so the fee is gone.
 */
const refuse = (text: string, reason: string): CallToolResult => ({
  content: [
    { type: "text", text: `${reason === "failed" ? "Not paid" : "Nothing was sent"}. ${text}` },
  ],
  structuredContent: { status: "not_paid", reason },
  isError: true,
});

const digits = (text: string) => text.replace(/[^\d]/g, "");

/** The person a name or a number means, or null. */
export function whoIs(people: readonly Person[], text: string): Person | null {
  const wanted = text.trim().toLowerCase();
  const number = digits(text);
  return (
    people.find((p) => p.name.toLowerCase() === wanted) ??
    people.find((p) => number.length > 6 && digits(p.number) === number) ??
    null
  );
}

const when = (unixSeconds: number) => new Date(unixSeconds * 1000).toISOString().slice(0, 10);

function describePeriod(seconds: number): string {
  const days = seconds / 86_400;
  if (days >= 1) return days === 1 ? "any 24 hours" : `any ${Math.round(days)} days`;
  return `any ${Math.round(seconds / 60)} minutes`;
}

function budgetLine(budget: AssistantBudget, asset: string): string {
  const left = leftInBudget(budget);
  return `${left} ${asset} of ${budget.limit} ${asset} left for ${describePeriod(budget.windowSeconds)}, until ${when(budget.until)}.`;
}

/** Why a payment did not happen, in a sentence for the user. */
function refusal(error: MergenError, person: Person): string {
  switch (error.reason) {
    case "person_changed":
      return `Somebody else has ${person.name}'s number now. Ask ${person.name} for their new number.`;
    case "not_found":
    case "expired":
      return `${person.name}'s number is not linked to a wallet any more.`;
    case "over_limit":
      return "That is more than the budget allows right now.";
    case "stopped":
      return "The budget has ended, or the payer took it away.";
    case "not_enough":
      return "The payer's wallet does not have enough.";
    case "no_line":
      return `The payer's wallet or ${person.name}'s cannot hold this currency yet.`;
    default:
      return error.message;
  }
}

export function createServer(
  assistant: ReadAssistant,
  deployment: Deployment = TESTNET_DEPLOYMENT,
  {
    answerWithinMs = ANSWER_WITHIN_MS,
    giveUpAfterMs = GIVE_UP_AFTER_MS,
  }: { answerWithinMs?: number; giveUpAfterMs?: number } = {},
): McpServer {
  const link = (hash: string) => explorerUrl(deployment.explorerUrl, "tx", hash);
  /** The one payment that is on its way, or that ended after the model stopped listening. */
  let open: Open | null = null;
  /** The same, and a payment that hangs for good does not keep the others out for ever. */
  const stillOpen = (): Open | null => {
    if (open && !open.ending && Date.now() - open.since > giveUpAfterMs) {
      open.ending = { status: "broke", error: null };
    }
    return open;
  };
  /** For a payment of ours that nobody could follow to its end: when it could last be taken. */
  const lastMoment = new Map<string, number>();

  /** The end of a payment, for whoever asks about it afterwards. */
  const tell = (what: string, ending: Ending): CallToolResult => {
    switch (ending.status) {
      case "paid":
        return answer(`Paid ${what}. It went through.\n${link(ending.hash)}`, {
          status: "paid",
          hash: ending.hash,
          url: link(ending.hash),
        });
      case "not_paid": {
        // The text for "failed" says it better: nothing moved except the fee.
        const moved = ending.reason === "failed" ? "" : ", and no money moved";
        return answer(`${what} was not paid${moved}. ${ending.text}`, {
          status: "not_paid",
          reason: ending.reason,
        });
      }
      case "unknown":
        return answer(
          `${what}: it was sent, and its outcome is still not known. Ask payment_status about ${ending.hash}.`,
          { status: "unknown", hash: ending.hash, url: link(ending.hash) },
        );
      default:
        return answer(
          `${what}: no answer came, and it is not known whether it was sent. list_people shows whether the budget was spent.`,
          { status: "unknown" },
        );
    }
  };
  const server = new McpServer(
    { name: "mergen", version: VERSION },
    { capabilities: { tools: {} }, instructions: INSTRUCTIONS },
  );

  server.registerTool(
    "list_people",
    {
      title: "People this assistant may pay",
      description:
        "Lists the people in the assistant's budget and how much of the budget is left. Reads only.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async () => {
      const file = await assistant();
      if (!file) return answer(NOT_SET_UP, { people: [] });
      const { people, asset, budgetId } = file;
      const budget = await readBudget({ deployment, id: budgetId });
      if (!budget) return answer("There is no budget any more: it ended or was taken away.", {});
      const names = people.map((p) => `${p.name} (${p.number})`).join(", ");
      return answer(`May pay: ${names}. ${budgetLine(budget, asset)}`, {
        people: people.map(({ name, number }) => ({ name, number })),
        asset,
        left: leftInBudget(budget),
        limit: budget.limit,
        windowSeconds: budget.windowSeconds,
        total: budget.total,
        spent: budget.spent,
        until: new Date(budget.until * 1000).toISOString(),
      });
    },
  );

  server.registerTool(
    "find_person",
    {
      title: "Look a phone number up",
      description:
        "Finds out whether a phone number is linked to a wallet, and which three pictures stand for the person. Reads only. The lookup service does not learn the number.",
      inputSchema: z.object({
        person: z
          .string()
          .describe(
            "A phone number with its country code, or the name of a person from list_people",
          ),
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ person: text }) => {
      const people = (await assistant())?.people ?? [];
      const known = whoIs(people, text);
      const found = await resolvePhone(known?.number ?? text, { deployment });
      if (found.status !== "found") {
        const why = {
          none: "Nobody has linked this number.",
          expired: "The link behind this number has ended.",
          conflict: "The services disagree about this number. Do not pay it.",
          invalid: "This is not a possible phone number. It needs its country code.",
          rate_limited: "Too many lookups. Wait a moment.",
          unavailable: "The lookup could not be made right now.",
        }[found.status];
        return answer(why, { linked: false, status: found.status });
      }
      const { record } = found;
      const pictures = picturesInWords(record.mark);
      const changed =
        known !== null &&
        checkPerson(record, { mark: known.mark, owner: record.owner }) === "someone_else";
      const lines = [
        `Linked to a wallet. Pictures: ${pictures}.`,
        `The same person has had this number since ${record.markSince.slice(0, 10)}.`,
        changed
          ? `Careful: this is not the ${known.name} of the budget. Somebody else has the number now, and a payment to it will be refused.`
          : known
            ? `${known.name} is in the budget.`
            : "This number is not in the budget, so this assistant cannot pay it.",
      ];
      return answer(lines.join(" "), {
        linked: true,
        pictures,
        since: record.markSince,
        inBudget: known !== null && !changed,
      });
    },
  );

  server.registerTool(
    "pay_person",
    {
      title: "Pay a person",
      description:
        "Pays a person of the budget with test money, in the currency list_people names. Stellar refuses the payment if it is over the limit, if the person is not in the budget, if they have unlinked their number, or if somebody else has it now.",
      inputSchema: z.object({
        person: z.string().describe("A name or a phone number from list_people"),
        amount: z
          .string()
          .regex(/^\d+(\.\d{1,7})?$/)
          .describe('How much, as a decimal, for example "4.50"'),
        note: z
          .string()
          .max(64)
          .optional()
          .describe("A short public note that goes with the money"),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    },
    async ({ person: text, amount, note }, ctx) => {
      const file = await assistant();
      if (!file) return refuse(NOT_SET_UP, "not_set_up");
      const { people, asset, budgetId } = file;
      const places = { deployment, id: budgetId };
      const key = Keypair.fromSecret(file.secret);
      const person = whoIs(people, text);
      if (!person) {
        const names = people.map((p) => p.name).join(", ");
        return refuse(`"${text}" is not in the budget. It has: ${names}.`, "not_a_listed_person");
      }
      const earlierOne = stillOpen();
      if (earlierOne && (!earlierOne.ending || earlierOne.ending.status === "unknown")) {
        const where = earlierOne.ending
          ? "was sent, and it is not known yet how it ended"
          : "is still on its way";
        return refuse(
          `An earlier payment (${earlierOne.what}) ${where}. This assistant sends one at a time. Ask payment_status, without a hash, how it ended. Then call pay_person again only if this is another payment that the user asked for.`,
          "earlier_payment_open",
        );
      }
      if (earlierOne?.ending) {
        // The earlier answer came after the host had stopped waiting. A model that saw only a
        // failure tries again: it is told the end first, and nothing is sent this time.
        const { what, ending } = earlierOne;
        open = null;
        const earlier = tell(what, ending);
        const [first] = earlier.content as { text: string }[];
        return {
          content: [
            {
              type: "text",
              text: `Nothing new was sent. First, how the payment before this one ended: ${first!.text}\nIf the user asked for one payment, that was it. For another one, call pay_person again.`,
            },
          ],
          structuredContent: { status: "not_paid", reason: "earlier_payment_ended" },
          isError: true,
        };
      }

      const what = `${amount} ${asset} to ${person.name}`;
      const sending: Open = { what, ending: null, since: Date.now() };
      open = sending;
      const work: Promise<Ending> = spendAsAssistant({
        ...places,
        spender: key.publicKey(),
        signer: key,
        identifier: person.identifier,
        amount,
        note,
      })
        .then(
          ({ hash }): Ending => ({ status: "paid", hash }),
          (err: unknown): Ending => {
            if (!(err instanceof MergenError)) return { status: "broke", error: err };
            if (err.reason === "timeout" && err.hash) {
              // The SDK gives up only after the last moment a ledger could take it.
              lastMoment.set(err.hash, Math.floor(Date.now() / 1000));
              return { status: "unknown", hash: err.hash };
            }
            return { status: "not_paid", text: refusal(err, person), reason: err.reason };
          },
        )
        // What came first stays: a payment that was given up is not brought back.
        .then((ending) => (sending.ending ??= ending));
      let timer: ReturnType<typeof setTimeout> | undefined;
      const tooLong = new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), answerWithinMs);
      });
      const ending = await Promise.race([work, tooLong]);
      // What is left of the budget belongs to the answer, so the same time counts for it.
      const left = ending?.status === "paid" ? readBudget(places).catch(() => null) : null;
      const budget = await Promise.race([left, tooLong]);
      clearTimeout(timer);
      if (ending === null) {
        return answer(
          `Stellar has not decided the payment (${what}) yet. Do not pay again. Ask payment_status, without a hash, in a moment.`,
          { status: "unknown" },
        );
      }
      // A host that has stopped waiting does not read this answer: it is kept for the next call.
      // And while nobody knows how the payment ended, no other one follows it.
      const isRead = !ctx.mcpReq.signal.aborted;
      if (isRead && ending.status !== "unknown" && open === sending) open = null;
      switch (ending.status) {
        case "paid": {
          const { hash } = ending;
          const rest = budget ? `\n${budgetLine(budget, asset)}` : "";
          return answer(`Paid ${amount} ${asset} to ${person.name}.\n${link(hash)}${rest}`, {
            status: "paid",
            hash,
            url: link(hash),
            person: person.name,
            amount,
            asset,
          });
        }
        case "unknown":
          return answer(
            `The payment was sent and its outcome is not known yet. Do not pay again. Ask payment_status about ${ending.hash}.`,
            { status: "unknown", hash: ending.hash, url: link(ending.hash) },
          );
        case "not_paid":
          return refuse(ending.text, ending.reason);
        default:
          throw ending.error;
      }
    },
  );

  server.registerTool(
    "payment_status",
    {
      title: "How a payment ended",
      description:
        "Says whether a payment that was sent went through. Without a hash it tells how the last payment ended whose outcome pay_person did not know. Reads only.",
      inputSchema: z.object({
        hash: z
          .string()
          .regex(/^[0-9a-f]{64}$/)
          .optional()
          .describe("The hash from pay_person, when it gave one"),
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ hash: asked }, ctx) => {
      let hash = asked;
      if (hash === undefined) {
        const last = stillOpen();
        if (!last) return answer("No payment is waiting for an answer.", { status: "none" });
        const { what, ending } = last;
        if (!ending) {
          return answer(
            `${what}: it is still on its way. Ask again in a moment, and do not pay again.`,
            { status: "unknown" },
          );
        }
        if (ending.status !== "unknown") {
          open = null;
          return tell(what, ending);
        }
        hash = ending.hash;
      }
      const data = { hash, url: link(hash) };
      const seen = await paymentStatus(deployment.rpcUrl, hash).catch(() => null);
      if (!seen) {
        return answer(
          `Stellar could not be asked just now. Ask again in a moment, and do not pay again before the answer.\n${link(hash)}`,
          { status: "unknown", ...data },
        );
      }
      const { status, ledgerTime } = seen;
      const end = lastMoment.get(hash);
      const neverTaken = status === "unknown" && end !== undefined && ledgerTime > end;
      // It keeps the next payment waiting until its own end is known, and no longer.
      const isKnown = status !== "unknown" || neverTaken;
      const isRead = !ctx.mcpReq.signal.aborted;
      const { ending } = open ?? {};
      if (isKnown && isRead && ending?.status === "unknown" && ending.hash === hash) open = null;
      if (status === "paid") return answer(`It went through.\n${link(hash)}`, { status, ...data });
      if (status === "failed") {
        return answer(
          `Stellar refused it. No money moved, except the network fee.\n${link(hash)}`,
          { status, ...data },
        );
      }
      if (neverTaken) {
        return answer(
          `No ledger took it, and none can any more. No money moved, so it is safe to pay again if the user still wants to.\n${link(hash)}`,
          { status: "not_paid", reason: "not_included", ...data },
        );
      }
      const text =
        end !== undefined
          ? "The network cannot say yet: its last ledger is from before the moment this payment could last be taken. Ask again in a moment, and do not pay again before the answer."
          : "The network does not know this payment. That is also its answer while a payment is still on its way: if it was sent in the last few minutes, ask again in a moment and do not pay again. Otherwise it was never taken, or it is more than a day old.";
      return answer(`${text}\n${link(hash)}`, { status, ...data });
    },
  );

  return server;
}
