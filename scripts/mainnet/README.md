# scripts/mainnet: Mergen on Stellar's main network

A small, honest proof that Mergen works with real money: the two contracts, **one made-up number**, a payment to it from an ordinary Stellar wallet, and a payment that Stellar refuses after an unlink. The demo itself stays on the test network.

> [!IMPORTANT]
> Everything here spends real XLM. A maintainer runs it by hand in a terminal, and types `yes` before every step that spends. It refuses to run without a terminal, so an agent or CI cannot spend anything with it.

## Run it

```sh
pnpm install && pnpm build && pnpm contracts:build   # once
pnpm mainnet:rehearse --yes                          # the same steps on the test network, with test money
pnpm mainnet                                         # the real thing, one step at a time
```

`pnpm mainnet` says where things stand and does the next step. Stop it at any time with Ctrl C and run it again later: it goes on where it was.

The rehearsal runs the host's code in its own process. To rehearse the hosting step for real too, name a Vercel project of yours: `REHEARSE_HOST=name.vercel.app pnpm mainnet:rehearse --yes` gives it the rehearsal's settings and deploys it.

| Step         | What happens                                                                                       | What it costs (measured on 2026-12-15)             |
| ------------ | -------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| 1. Keys      | Three new Stellar keys and the lookup secret, in `~/.mergen/mainnet/keys.json` on your machine     | Nothing                                            |
| 2. Money     | Shows one address. Send the XLM it asks for from your own wallet                                   | 44 XLM; what is not spent comes back at the end    |
| 3. Contracts | Uploads both contracts, the same bytes that run on testnet, and creates them without an admin      | Up to about 32 XLM. Part of it is returned at once |
| 4. Link      | Links +44 7700 900 900 to a wallet of this deployment, for 90 days                                 | 5 XLM stay in two accounts; about 0.2 XLM in fees  |
| 5. Host      | Gives https://mergenpay.vercel.app its settings and deploys it                                     | Nothing                                            |
| 6. Wallet    | You pay `+447700900900*mergenpay.vercel.app` from your own wallet                                  | What you send; it goes to our own wallet           |
| 7. Proof     | A second made-up number is linked, paid and unlinked, and a payment signed before the unlink fails | About 0.5 XLM                                      |

`pnpm mainnet status` shows the contracts, the number, the host, the balances and every transaction. It only reads.

`pnpm mainnet:check` needs no key: it asks the directory who owns the number, asks the host as a wallet would, and looks how long the contracts are still stored. GitHub runs it every six hours and reports when something is not as it should be. With `--rehearse` it looks at the last rehearsal instead, and always reports its contracts: the test network stores a new contract for about 7 days, the main network for about 120.

`pnpm mainnet close G…` ends the deployment: it unlinks the number and sends everything left in the three accounts to your own address. The contracts stay on the network, because nobody can delete them.

## What goes where

- **Keys stay on your machine**, in `~/.mergen/mainnet/keys.json`, readable only by you. Keep a copy in a password manager. Without it the number can never be unlinked or moved by us again. Nothing here prints a key.
- **The vouching key is never on a server.** It signs one voucher per number, on this machine.
- **The lookup secret is on the host**, in its secret settings, because the host turns a number into the record's identifier. It is made for this deployment; the published test key is never used on the main network.
- **Public facts** go to `contracts/mainnet.json`: addresses, transactions and dates. Commit it after the launch. `pnpm chain:verify` then checks the code there too.

## Rules

- Only made-up numbers from the range reserved for fiction. Linking a number leaves a trace in the network's public history for good, so nobody's real number belongs here.
- The contracts are not audited. They hold no money: a payment goes from the payer's account straight to the recipient's.
- After a change to these scripts, rehearse before the real thing.
