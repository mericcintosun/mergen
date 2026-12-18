// Plays the AI assistant: a real MCP client that starts the server and calls its tools.
//
//   node try.mjs
//
// It sets an assistant up with a budget of 2 dollars for the sample number, pays 1.50 and then
// tries to pay 1 more. Stellar refuses that one. At the end the budget is taken away.

import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const asset = process.argv.includes("--xlm") ? "XLM" : "USDC";
const folder = await mkdtemp(join(tmpdir(), "mergen-assistant-"));
const env = { ...process.env, MERGEN_ASSISTANT_DIR: folder };
const server = ["npx", "--no-install", "mergen-mcp"];

function terminal(...args) {
  const done = spawnSync(server[0], [...server.slice(1), ...args], { env, stdio: "inherit" });
  if (done.status !== 0) throw new Error(`mergen-mcp ${args[0]} did not work`);
}

terminal("setup", "--person", "Sample=+447700900100", "--limit", "2", "--asset", asset);
const client = new Client({ name: "try", version: "1.0.0" });
try {
  await client.connect(
    new StdioClientTransport({ command: server[0], args: server.slice(1), env }),
  );
  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args });
    console.log(`\n${name} ${JSON.stringify(args)}\n  ${result.content[0].text}`);
    return result;
  };
  const { tools } = await client.listTools();
  console.log(`\nThe server offers: ${tools.map((tool) => tool.name).join(", ")}`);

  await call("list_people");
  await call("find_person", { person: "Sample" });
  const paid = await call("pay_person", { person: "Sample", amount: "1.50", note: "Coffee" });
  await call("payment_status", { hash: paid.structuredContent.hash });
  const refused = await call("pay_person", { person: "Sample", amount: "1" });
  if (!refused.isError) throw new Error("the second payment should have been over the limit");
} finally {
  await client.close();
  terminal("stop");
  await rm(folder, { recursive: true, force: true });
}
