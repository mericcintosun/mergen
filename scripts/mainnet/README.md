# scripts/mainnet: Mergen on Stellar's main network

A small, honest proof that Mergen works with real money: the directory and the pay contract, **one made-up number**, a payment to it from an ordinary Stellar wallet, and two payments that Stellar refuses, one after the number moved to another wallet and one after it was unlinked. The demo itself stays on the test network, and so do the mandate contract and the example.

It ran on 19 December 2026, from 23:36 UTC. What it left is in [contracts/deployments/mainnet.json](../../contracts/deployments/mainnet.json), and the [README](../../README.md#on-stellars-main-network) links every transaction.

> [!IMPORTANT]
> Everything here spends real XLM. A maintainer runs it by hand in a terminal, and types `yes` before every step that spends. It refuses to run without a terminal, so an agent or CI cannot spend anything with it.

## Run it

```sh
pnpm install && pnpm build && pnpm contracts:build   # once
pnpm --filter @mergenpay/hosted build                   # once, for the rehearsal: the host's code
pnpm mainnet:rehearse --yes                          # the same steps on the test network, with test money
pnpm mainnet                                         # the real thing, one step at a time
```

`pnpm mainnet` says where things stand and does the next step. Stop it at any time with Ctrl C and run it again later: it goes on where it was.

The rehearsal runs the host's code in its own process. To rehearse the hosting step for real too, name a Vercel project of yours: `REHEARSE_HOST=name.vercel.app pnpm mainnet:rehearse --yes` gives it the rehearsal's settings and deploys it.

| Step         | What happens                                                                                                                                          | What it cost on 2026-12-19                                                                                 |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| 1. Keys      | Four new Stellar keys and the lookup secret, in `~/.mergen/mainnet/keys.json` on your machine                                                         | Nothing                                                                                                    |
| 2. Money     | Shows one address. Send the XLM it asks for from your own wallet                                                                                      | 46 XLM; what is not spent comes back at the end                                                            |
| 3. Contracts | Uploads the directory and the pay contract, the same bytes that the demo runs on testnet, and creates them without an admin                           | 30.2 XLM: 15.69 and 14.37 for the code, 0.16 to create the two. 6.3 XLM more was held and returned at once |
| 4. Link      | Links +44 7700 900 900 to a wallet of this deployment, for 90 days                                                                                    | 3.6 XLM go into two accounts of ours; 0.08 XLM fee                                                         |
| 5. Host      | Gives https://mergenpay.vercel.app its settings and deploys it                                                                                        | Nothing                                                                                                    |
| 6. Wallet    | You pay `+447700900900*mergenpay.vercel.app` from your own wallet                                                                                     | What you send; it goes to our own wallet                                                                   |
| 7. Proof     | A second made-up number is linked, paid, moved to another wallet, paid again and unlinked. Payments signed before the move and before the unlink fail | 2 XLM go into a fourth account of ours; 0.08 XLM fee                                                       |

The launch spent 30.38 XLM for good, nearly all of it on storing the code. Before it, the price was asked from the main network itself, with a simulation that signs and sends nothing: about 35 XLM. The network took less.

`pnpm mainnet status` shows the contracts, the number, the host, the balances and every transaction. It only reads.

`pnpm mainnet:check` needs no key: it asks the directory who has the number, asks the host as a wallet would, and looks how long the contracts are still stored. GitHub runs it on a schedule, several times a day, and reports when something is not as it should be. With `--rehearse` it looks at the last rehearsal instead, and always reports its contracts: the test network stores a new contract for about 7 days, the main network for about 120.

`pnpm mainnet close G…` ends the deployment: it unlinks the number and sends everything left in the four accounts to your own address. Name a wallet of your own, not the deposit address of an exchange: this sends no memo. Copy that address from your own wallet, and never from the history of these accounts: strangers have sent each of them a crumb from an address that looks like yours. The contracts stay on the network, because nobody can delete them. The linked wallet can hold dollars (USDC), and anybody can send it some: they go to your address with the rest when your wallet can hold USDC too. When it cannot, `close` says so and sends nothing from that account until you have added USDC to your wallet.

Every question waits for an answer that is typed after it is on the screen. What you typed while a step was still working does not count. If less arrives in step 2 than was asked for, because an exchange took its fee out of the amount, the tool says how much is there and exactly how much is still missing.

## What goes where

- **Keys stay on your machine**, in `~/.mergen/mainnet/keys.json`, readable only by you. Keep a copy in a password manager. Without it the number can never be unlinked or moved by us again. Nothing here prints a key.
- **The vouching key is never on a server.** It signs one approval per number, on this machine.
- **The lookup secret is on the host**, in its secret settings, because the host turns a number into the record's identifier. It is made for this deployment; the published test key is never used on the main network.
- **Public facts** go to `contracts/deployments/mainnet.json`, in the shape of the other two files there: addresses, transactions and dates. It is committed, and `pnpm chain:verify` checks the code there too. Do not lose it before that: the tool stops when the keys are there and this file is not, and also when this file is there and the keys are not. It never makes new keys for a launch that has some.

## How it is built

[run.mjs](run.mjs) is the command line and the order of things. Each step is a file in [steps/](steps). What every step needs is in [session.mjs](session.mjs): the network, the keys, what is done so far, and the questions to the person at the terminal. [profile.mjs](profile.mjs) holds everything that differs between the main network and the rehearsal, and [vault.mjs](vault.mjs) the two files on the disk. The calls to the network and to the contracts are the same modules the testnet scripts use ([scripts/lib](../lib)).

## Rules

- Only made-up numbers from the range reserved for fiction. Linking a number leaves a trace in the network's public history for good, so nobody's real number belongs here.
- The contracts are not audited. They hold no money: a payment goes from the payer's account straight to the recipient's.
- After a change to these scripts, rehearse before the real thing.
