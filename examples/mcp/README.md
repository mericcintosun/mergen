# An assistant that pays people by phone number

[`@mergenpay/mcp`](../../packages/mcp/README.md) is a server for AI assistants (MCP). It can pay the people you name, up to the limit you set, on Stellar's test network. The limit is a rule on Stellar that the payer signed. It holds whatever the assistant is told.

## See it work, without an assistant

```sh
npm install
npm start
```

[try.mjs](try.mjs) plays the assistant: it sets a budget of 2 dollars up, pays 1.50 to the sample number, tries to pay 1 more and is refused, and takes the budget away again. If nobody is selling test dollars at the moment, use `npm start -- --xlm`.

## Add it to your assistant

Make the assistant's key and its budget once, in a terminal:

```sh
npx @mergenpay/mcp setup --person "Sample=+447700900100" --limit 20 --period 7
```

Then add the server. Most assistants take the lines in [mcp.json](mcp.json); in Claude Code it is one command:

```sh
claude mcp add mergen -- npx -y @mergenpay/mcp
```

Now ask: "Who can you pay?", then "Pay Sample 1.50 for coffee."
