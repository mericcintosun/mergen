/** `mergen find`: who is behind a number. */
import {
  isPracticeNumber,
  picturesInWords,
  picturesOf,
  resolvePhone,
  type ResolveResult,
} from "@mergenpay/sdk";
import type { Command } from "./args";
import type { RunDeps } from "./run";

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { dateStyle: "long", timeZone: "UTC" });

/** "🦊 🌙 🍋  fox, moon, lemon" */
export function picturesLine(mark: number): string {
  const emoji = picturesOf(mark).map((picture) => picture.emoji);
  return `${emoji.join(" ")}  ${picturesInWords(mark)}`;
}

function describe(result: ResolveResult): string[] {
  switch (result.status) {
    case "found": {
      const { record } = result;
      return [
        "Linked to a wallet.",
        // By its own rule the SDK finds none of these. Our number service does, when it is asked.
        ...(isPracticeNumber(result.e164)
          ? ["This is a practice number. Its login was a pretend one, and proves nothing."]
          : []),
        `  Pictures  ${picturesLine(record.mark)}`,
        `  Person    has had this number since ${day(record.markSince)}`,
        `  Wallet    ${result.destination}`,
        `            behind this number since ${day(record.ownerSince)}`,
        `  Ends      ${day(record.expiresAt)}, unless its owner renews it`,
        "",
        "The person sees the same three pictures. They change if anybody else gets the number.",
        result.path === "blind"
          ? "Nobody was told which number you looked up: only a blinded point left this machine."
          : "The number was sent to the lookup service.",
      ];
    }
    case "none":
      return ["Nobody has linked this number."];
    case "expired":
      return [`The link behind this number ended on ${day(result.expiredAt)}.`];
    case "conflict":
      return ["The services disagree about this number. Do not pay it."];
    case "invalid":
      return ["This is not a possible phone number. Start with + and the country's code."];
    case "rate_limited":
      return [`Too many lookups from here. Try again in ${result.retryAfter} seconds.`];
    case "unavailable":
      return ["The lookup could not be made right now. Try again in a moment."];
  }
}

const EXIT: Record<ResolveResult["status"], number> = {
  found: 0,
  none: 1,
  expired: 1,
  conflict: 1,
  invalid: 2,
  rate_limited: 3,
  unavailable: 3,
};

/** Never prints the number itself: terminals keep their history. */
export async function find(command: Command, deps: RunDeps): Promise<number> {
  const result = await resolvePhone(command.number, {
    ...command.services,
    ...(deps.fetch ? { fetch: deps.fetch } : {}),
  });
  if (command.json) {
    const hidden = (key: string, value: unknown) => (key === "e164" ? undefined : value);
    const found = result.status === "found" ? result : null;
    const pictures = found ? picturesOf(found.record.mark).map((p) => p.en) : undefined;
    const practice = found && isPracticeNumber(found.e164) ? true : undefined;
    deps.out(JSON.stringify({ ...result, pictures, practice }, hidden, 2));
  } else {
    for (const line of describe(result)) deps.out(line);
  }
  return EXIT[result.status];
}
