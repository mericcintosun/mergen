/**
 * What the assistant keeps on this machine, in two files that only this user can read:
 *
 * - assistant.json: the assistant's own key, its budget and the names of the people in it. The
 *   server reads this one. Whoever gets the key can do what the budget allows and no more.
 * - payer.json: the key of the test wallet the money comes from, when `setup` made one. The
 *   server never opens it. It is there so that `stop` can take the budget away.
 */
import { access, chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import * as z from "zod";

const person = z.object({
  /** What the assistant calls them, for example "Sample". */
  name: z.string().min(1),
  number: z.string().regex(/^\+[1-9][0-9]{6,14}$/),
  identifier: z.string().regex(/^[0-9a-f]{64}$/),
  /** The person, as they were when the budget was made. */
  mark: z.number().int().nonnegative(),
});
export type Person = z.infer<typeof person>;

const assistantFile = z.object({
  network: z.literal("testnet"),
  secret: z.string().startsWith("S"),
  budgetId: z.string().regex(/^\d+$/),
  asset: z.string(),
  people: z.array(person).min(1),
});
export type AssistantFile = z.infer<typeof assistantFile>;

export const folderOf = (env: Record<string, string | undefined>): string =>
  env.MERGEN_ASSISTANT_DIR ?? join(homedir(), ".config", "mergen-assistant");

const ASSISTANT = "assistant.json";
const PAYER = "payer.json";

async function write(folder: string, name: string, value: unknown): Promise<void> {
  await mkdir(folder, { recursive: true, mode: 0o700 });
  const path = join(folder, name);
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  await chmod(path, 0o600); // also when the file was there before
}

async function read(folder: string, name: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(join(folder, name), "utf8"));
  } catch {
    return null;
  }
}

/** The assistant's file, or null when there is none or it is damaged. */
export async function readAssistant(folder: string): Promise<AssistantFile | null> {
  return assistantFile.safeParse(await read(folder, ASSISTANT)).data ?? null;
}

/** Whether the assistant's file is in the folder at all, readable or not. */
export const hasAssistantFile = (folder: string): Promise<boolean> =>
  access(join(folder, ASSISTANT)).then(
    () => true,
    () => false,
  );

export const writeAssistant = (folder: string, file: AssistantFile) =>
  write(folder, ASSISTANT, file);

export async function readPayerSecret(folder: string): Promise<string | null> {
  const file = z.object({ secret: z.string() }).safeParse(await read(folder, PAYER));
  return file.data?.secret ?? null;
}

export const writePayerSecret = (folder: string, secret: string) =>
  write(folder, PAYER, { network: "testnet", secret });

export async function removeFiles(folder: string): Promise<void> {
  for (const name of [ASSISTANT, PAYER]) await rm(join(folder, name), { force: true });
}
