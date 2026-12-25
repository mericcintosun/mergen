# @mergenpay/mcp

Lets an AI assistant pay people by phone number, on Stellar's **test network**, within a budget that Stellar itself enforces.

You name the people and the limit once, and sign. From then on the assistant can pay those people with your money and nobody else, up to that limit and no further. The rule is in a contract on Stellar, not in a prompt: it holds whatever the assistant is told, and whoever copies the assistant's key can do no more with your money than the rule allows. The money stays in your own wallet until it is paid.

## Set it up

```sh
npx @mergenpay/mcp setup --person "Sample=+447700900100" --limit 20 --period 7
```

This makes a key for the assistant, a new wallet with free test money to pay from, and a budget: at most 20 dollars in any 7 days, for 30 days. The contract counts how many periods fit into that time, rounded to a whole number, and keeps a limit for all of it as well, here 80 dollars. Node 22.12 or newer.

| Option                   | What it does                                                                              |
| ------------------------ | ----------------------------------------------------------------------------------------- |
| `--person <name=number>` | Somebody the assistant may pay. Once for each, up to ten                                  |
| `--limit <amount>`       | The most in each period (20)                                                              |
| `--period <days>`        | The length of a period (7)                                                                |
| `--days <days>`          | How long the budget lasts (30, at most 150)                                               |
| `--asset XLM`            | Pays in XLM and not in dollars (USDC)                                                     |
| `--from <address>`       | Pays from a test wallet of your own. It signs the budget, and `stop`; its key stays in it |

Real phone numbers need version 0.3.0 or newer. A budget is for real phone numbers or for made-up ones, and not for both: different ones vouch for them, and a budget on Stellar goes by one. For a second budget, set `MERGEN_ASSISTANT_DIR` to another folder, for `setup` and for the server.

Then add the server to your assistant:

```json
{
  "mcpServers": {
    "mergen": { "command": "npx", "args": ["-y", "@mergenpay/mcp"] }
  }
}
```

In Claude Code: `claude mcp add mergen -- npx -y @mergenpay/mcp`. You can add the server first and set it up later: until then its tools say how.

`npx @mergenpay/mcp stop` takes the budget away on Stellar and deletes the assistant's key. After `--from`, your own wallet signs that too.

## What the assistant can do

| Tool             | What it does                                                                                 | Can it spend? |
| ---------------- | -------------------------------------------------------------------------------------------- | ------------- |
| `list_people`    | Who is in the budget, and how much of it is left                                             | No            |
| `find_person`    | Whether a number is linked, and the three pictures of the person, which that person sees too | No            |
| `pay_person`     | Pays a person of the budget, with an optional public note                                    | Yes           |
| `payment_status` | How a payment ended, for the rare case that nobody could say at once                         | No            |

`pay_person` answers within 40 seconds, because a host waits about a minute for a tool and tells the assistant nothing after that. If Stellar has not decided by then, the answer is that the outcome is not known yet, and `payment_status` without a hash says how it ended. Until that is known the server sends no other payment, so an assistant that tries again does not pay twice. It knows that only while it runs. After a new start, look at what `list_people` says is left of the budget before you pay again.

## What Stellar refuses

Each of these is checked by the contract inside the payment, so nothing moves:

- more than the limit for the period or for all of it, or after the end date;
- anybody who is not in the budget;
- a person who has unlinked their number, or whose link has ended. A real number is linked for 30 days at a time;
- somebody else who has the number now. The budget names people, not wallets: if a person moves their number to another wallet themselves, the payment follows them.

## What it keeps on your machine

Two files in `~/.config/mergen-assistant` (or in `MERGEN_ASSISTANT_DIR`), readable only by you. `assistant.json` has the assistant's key, the budget's number and the names you gave. `payer.json` has the key of the test wallet that `setup` made. The server never opens that one: it is there for `stop`.

Phone numbers are looked up blind: the lookup service does not learn which number was asked for. Notes and amounts are public on Stellar.

## Try it without an assistant

[examples/mcp](../../examples/mcp) is a small client that sets a budget up, pays, is refused over the limit, and takes the budget away.

Not audited. Test network only.
