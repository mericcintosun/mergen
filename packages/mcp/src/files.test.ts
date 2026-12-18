import { mkdtemp, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Keypair } from "@stellar/stellar-sdk";
import { beforeEach, describe, expect, it } from "vitest";
import {
  folderOf,
  readAssistant,
  readPayerSecret,
  removeFiles,
  writeAssistant,
  writePayerSecret,
  type AssistantFile,
} from "./files";

let folder: string;
beforeEach(async () => {
  folder = join(await mkdtemp(join(tmpdir(), "mergen-mcp-")), "assistant");
});
const file: AssistantFile = {
  network: "testnet",
  secret: Keypair.random().secret(),
  budgetId: "18446744073709551557",
  asset: "USDC",
  people: [{ name: "Ada", number: "+447700900214", identifier: "ab".repeat(32), mark: 7 }],
};

describe("the assistant's files", () => {
  it("can be read by this user only", async () => {
    await writeAssistant(folder, file);
    await writePayerSecret(folder, "S-payer");
    expect(await readAssistant(folder)).toEqual(file);
    for (const name of ["assistant.json", "payer.json"]) {
      expect((await stat(join(folder, name))).mode & 0o777).toBe(0o600);
    }
    expect((await stat(folder)).mode & 0o777).toBe(0o700);
  });

  it("keep the payer's key apart from what the server reads", async () => {
    await writeAssistant(folder, file);
    await writePayerSecret(folder, "S-payer");
    expect(JSON.stringify(await readAssistant(folder))).not.toContain("S-payer");
    expect(await readPayerSecret(folder)).toBe("S-payer");
  });

  it("count as missing when they are damaged, and are gone after stop", async () => {
    expect(await readAssistant(folder)).toBeNull();
    await writeAssistant(folder, file);
    await writeFile(join(folder, "assistant.json"), '{"network":"mainnet"}');
    expect(await readAssistant(folder)).toBeNull();
    await removeFiles(folder);
    expect(await readPayerSecret(folder)).toBeNull();
  });

  it("are where the environment says, or in the user's own settings folder", () => {
    expect(folderOf({ MERGEN_ASSISTANT_DIR: "/x" })).toBe("/x");
    expect(folderOf({})).toMatch(/\.config\/mergen-assistant$/);
  });
});
