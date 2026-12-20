# Changelog

Every change that a user or a developer can notice, newest first. Dates are in UTC. The commits behind each entry are in the git history.

## After v0.2.0

### 2026-12-19, evening: on Stellar's main network

- The directory and the pay contract, the same code as on the test network, run on Stellar's main network since 23:36 UTC. One made-up number is linked there, +44 7700 900 900, and a wallet that takes `name*domain` pays it at `mergenpay.vercel.app`.
- An ordinary Stellar wallet paid the number. Then the proof ran on the main network: a payment signed before a move, and one signed before the number was turned off, both failed. The transactions are in the README and in [contracts/deployments/mainnet.json](contracts/deployments/mainnet.json).
- The packages are on npm under `@mergenpay`, and the film is on YouTube.
- The landing page shows the record of the main network as proof: the number with the pictures Stellar drew for it, each step with its date and a link to it on Stellar, and the two payments that Stellar refused. A quiet line under the first button leads there.

## v0.2.0

The person behind the number: one can change wallets and keep the number, and the payer can tell that it is still the same person.

### 2026-12-18 and 19

**New**

- **Change wallets, keep your number.** "Change wallet" moves a number to another wallet. Both wallets approve it and nobody else is asked. A payment that was approved for the old wallet does not go through.
- **Three pictures for every person.** Stellar draws them when somebody first gets a number. The owner and the payer see the same three. They stay when the number moves, and change when somebody else gets it: then the app stops and asks before it pays.
- **A wallet that stays.** The app makes a wallet that opens with a fingerprint or a face. It is still there after the page was closed, with its number, and it pays with a touch. Where a passkey cannot open an ordinary account, the app makes a smart wallet with it. "I made a wallet here before" opens it on another device.
- **Payments every month.** After a payment, "Repeat every month" sets up five more. They follow the person to a new wallet, and stop when the number is turned off. The money stays in the payer's wallet until each payment.
- **Dollars at the live price.** Amounts are typed in dollars, also when XLM is sent, and Stellar compares the two inside the payment. The amount is shown in the reader's own money as well.
- **English, Spanish and Turkish,** on the site and in the app. The language switch lists them by name, and numbers and dates in Spanish follow the device's country.
- **A number of your own,** proven with Telegram, on a host that has it switched on. The public site does not yet.

**The app and the site**

- The first screen is three steps and one button, and the steps tick themselves off. The guide after it has five things to try.
- My number shows what is in the wallet, and uses a large screen for two columns.
- A new landing page, with figures that answer when they are pressed, a comparison with other ways to be paid, and a film of the app in use.
- Every page is in its HTML before the scripts arrive, in each language, so the words are there at once and without scripts.
- A demo number stays linked for 7 days instead of 24 hours.
- An amount in a currency that writes its sign like the dollar's (pesos, Canadian dollars) is written with its letters beside the dollars, as in "about MXN 92.59".
- The code is in folders by what a person does (`features`), with the state apart (`state/machine`, `state/effects`, `state/wallets`).

**Packages** (0.2.0, on npm under [`@mergenpay`](https://www.npmjs.com/org/mergenpay) since 20 December; `@mergen` belongs to somebody else)

- `@mergenpay/sdk`: `payPhoneNumber` does a whole payment in one call, and knows whether it is the same person as last time. Moves, standing orders, allowances, live rates, and numbers of an app's own users. Without any settings everything uses the public demo.
- `@mergenpay/passkey`, new: a Stellar wallet that opens with a passkey, and in `@mergenpay/passkey/smart` a smart wallet for the passkeys that give no secret.
- `@mergenpay/mcp`, new: an MCP server with which an AI assistant pays the people you name, up to a limit that Stellar enforces.
- `@mergenpay/cli`: `find`, `pay` and the rest work without settings.
- Eight examples, and a rewritten [integration guide](docs/INTEGRATE.md). CI installs the packed packages and runs them.
- Every transaction offers the same fee, and one that the network did not take is handed over again. A link in the app no longer waits for a minute and a half on a busy network.

**Services**

- The public site has a lookup key of its own. The sandbox keeps the published test key.
- All ways to look a number up share one limit for each caller: 60 a minute and 2,000 a day. The addresses of one IPv6 network count as one caller.
- `GET /v1/rates` gives live rates, and `POST /v1/orders/run` triggers a standing order that is due.
- The address service answers with an id memo for a number in a shared account.

**Contracts, after a review** (deployed again on testnet, as `demo` and `sandbox`)

- `mandate`: ending a rule always works. Before, a payment of another rule in the seconds between signing and sending made the end fail, so an assistant could keep a budget alive.
- `mandate`: an allowance that the payer took back at the token, or that ran out, does not come back with the next order. Rules that lost their allowance are over.
- `mandate`: a period is between a minute and 160 days, also for a single payment. One payment with a very long period could never be made.
- `mandate`: the events of a payment name the attester and the person's mark, like those of the pay contract.
- `directory`: when the same wallet links a number again after the link had run out, its date starts again, so a payer is told about a wallet they have not seen for a while. The person keeps the mark.
- `pay`: `link` refuses the pay contract itself as the party that vouches.

**Wallets, after a review**

- A smart wallet approves only the call that is sent. A Stellar server that asks it to approve another call is refused before anybody is asked.
- Making a smart wallet: the test money goes out after the wallet exists, a contract at its address that obeys another key is refused, and after a reload the app goes on with the passkey that an unfinished try made, instead of making a second one.
- When the device made the passkey but the try did not reach the end, the first screen says "One more press finishes your wallet." and no longer that nothing was made.
- A passkey is named with the day it was made, so that two of them can be told apart.
- Tests check that every secret is wiped after use.

### 2026-12-17

**Contracts** (new deployments on testnet, a `demo` and a `sandbox`)

- `directory`: every record has a `mark`, drawn by the network for a new person, and `move_to` takes a number to another wallet.
- `pay`: `worth` ties an amount to its value in dollars, checked with Reflector's price feed. `move_link` moves a number and opens the dollar line of the new wallet in one approval.
- `mandate`, new: standing orders, and allowances for an assistant with a limit, a list of people and an end date.
- `mergen-interface`, a crate with the types and clients for other contracts, and `one-per-number`, an example that uses it.

**Core and scripts**

- `core`: the three pictures of a mark, from a fixed list of 128, with their names in each language.
- `pnpm chain:proof` moves a number and shows that a payment signed before the move fails. The launch on the main network shows a move as well.
- Two deployments, and `pnpm chain:verify` compares both with this source.

### 2026-12-15

**The main network, prepared and not launched**

- `pnpm mainnet` puts the two contracts, one made-up number and a host for wallets on Stellar's main network, one step at a time. A maintainer runs it by hand and types `yes` before every step that spends. [scripts/mainnet](scripts/mainnet/README.md) has the steps and what they cost.
- `pnpm mainnet:rehearse` runs the same steps on the test network, with test money.
- The demo stays on the test network. Nothing in it can send a main-network transaction.

**SDK and core**

- Reading the directory, linking, unlinking and paying through the pay contract take a `networkPassphrase`. Without it they work on the test network, as before. `MAINNET` holds the main network's public addresses.
- A deployment can have a lookup key of its own: `newLookupSecret`, `lookupKeyFromHex` and `lookupPublicKeyFromHex` make it, and `resolvePhone` takes it as `lookupKey`. Without one, the published test key is used, as before.

**Services and hosting**

- The services can run as a host for the main network that only answers lookups. It holds no signing key, adds no memo and answers 503 until every setting is there.
- A check that only reads asks the directory, the host and the contracts' storage every six hours, once something is on the main network.

### 2026-12-14

**New**

- **Link the wallet you already have.** "Use my own wallet" links a demo number to a Stellar wallet in the browser. The wallet approves the link and the unlink itself, and the money lands in it.
- **Pay in dollars.** A payment is in dollars (USDC, a test dollar here) unless it is changed to XLM. Linking a number lets its wallet receive dollars, in the same approval.
- **Stellar checks the link inside every payment.** All payments in the app go through the pay contract. One that was approved before an unlink moves nothing after it.
- **Longer notes.** A note can be 64 bytes long and travels inside the payment.
- **A faster start.** The demo wallets are made as soon as the app is open, so the first link takes about 7 to 11 seconds after the press instead of 16.

**Payments and unlinking**

- The Pay tab looks the number up again every time it is opened.
- "Start over" asks first while a number is still linked, and offers to unlink it.
- Paying a number you unlinked says "Nothing was sent" as its headline.
- The app no longer says that "no one can pay" an unlinked number. It says what is true: the number no longer leads to your wallet.
- Bitget and Klever are no longer offered as wallets. Bitget's extension has no test network, and Klever's has no Stellar.

**Contracts** (a new deployment on testnet; the first one is no longer used)

- The pay contract moves XLM and USDC, takes a note, and has `link`, which registers a number and opens the owner's line for dollars in one approval.
- When the attester, and not the owner, deletes a live record, the number stays reserved for its owner for up to 7 days.
- A new customer inside a shared account counts as a new recipient.
- Tests with real signatures cover `register`, `link`, `revoke` and `pay`.

**SDK**

- A voucher is accepted only when the call the attester signed equals the expected `register` call byte for byte, signed by the attester's own address.
- A link that reached Stellar is never reported as failed. When the network cannot be asked how a transaction ended, the result is `timeout` with the number, the identifier and the transaction hash.
- Records that ask not to be found, and records of one customer inside a shared account, read as "none", because a plain payment cannot serve them.
- `watchPayments` reports payments again where event streams are blocked.
- `createGuestKeys` gives the faucet 45 seconds and checks the account before it reports a failure.
- `prepareCheckedPayment` takes an asset, an amount and a note, and says why the contract refused. `linkInDirectory` links through the pay contract. `claimDemoNumber` takes the pay contract as `pay`.
- `watchPayments` and `recentIncomingPayments` report issued assets, payments made through a contract with their note, and money that was changed on the way.
- `createGuestKeys` can buy the payer some test dollars, and `fundAccount` gives an address test money.
- A fee above 1 XLM is refused before anything is signed.

**Docs**

- [docs/INTEGRATE.md](docs/INTEGRATE.md): four ways to let another app, a wallet or a contract pay a phone number.

**Services and hosting**

- The number service limits callers per owner and overall, and groups IPv6 addresses, so one caller can no longer take every demo number.
- Every page is served with a content security policy.

## v0.1.0: 2026-12-13

The first public version: the directory and pay contracts on Stellar testnet, the three services, the SDK and the command line tool, and the web app that links a demo number, gets paid by number, pays a number and unlinks.
