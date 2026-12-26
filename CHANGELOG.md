# Changelog

Every change that a user or a developer can notice, newest first. Dates are in UTC. The commits behind each entry are in the git history.

## v0.3.1

The app shows a payment being stopped, and says on the way what each step means.

### 2026-12-26

- **Payments of [the example with two signatures](examples/two-approvals) have waited for real.** The longest wait had been half an hour. Now some that were signed on 24 December were sent 63 hours later. The one with Mergen that was signed before the number moved was refused, and the ordinary one went to the old wallet. The one for the new wallet was paid, and so was one to a smart wallet, with the room in its fee that the example leaves. The same payment without that room was refused.
- **[A new film](https://youtu.be/THVFqczpwew),** 2:48 long, with the payment that is stopped. The site and the README lead to it.

### 2026-12-25

- **The practice login starts with a number that is free.** There are a hundred for everybody, and one that is linked stays so for a day. The page picked one by chance, and on 25 December up to five of them were in use at a time, most by our own tests: one person in twenty would have been told to try again with another. Now the app looks for a free one while you read, and the page starts with it.
- **One slow server does not hold you up.** Several servers stand behind one address of Stellar's test network. On 25 December one of them sometimes took 10 to 26 seconds for an answer that otherwise takes half a second, and linking a number ended with "Mergen did not answer". Now a question that is still open after three seconds is asked again beside the first one, and the first answer counts. A payment that is signed is sent again after three seconds as well, and usually another server gets it, while the first one may still answer. That is safe: a ledger takes the same signed payment once. Stellar's other address, which knows what a wallet holds and what arrived, is asked in the same way: there the app could have waited for minutes. A wallet that asks for the address of a number gets its answer in the same way, where it got an error after 2.5 seconds.
- **A server that is too busy to look no longer counts as "there is no such account".** Somebody whose wallet has money could read that it has no account on this network.
- **Asking again about a payment that is already signed no longer gets a wrong no.** Stellar refuses such a payment the second time, because it is too late for it or because a ledger has it already. When Stellar could not be asked right then which of the two it was, the SDK said that no ledger had it. Whoever paid again after that could have paid twice.
- **While the assistant's server runs, it sends no other payment until it is known how the last one ended,** also when Stellar cannot be asked at that moment. Before, asking then was enough to forget a payment that may have been made, and the next one could have been a second one for the same thing. The same could happen when the program that the assistant runs in stopped waiting right after a payment.
- **After a change of wallets, the new payment is followed to its end.** On a bad connection the card said "That did not work" after 45 seconds, also about a payment that arrived a little later. When the connection is gone for so long that nobody can say how it ended, the next press asks about that same payment first. A new one is made only when it is sure that the last one never arrived.
- **A change of wallets waits up to 15 seconds for the payment that will be stopped,** where it was 8: a slow line left that step out of the tour. The next change starts only when both payments of the last one have their answers.
- **A sentence about other projects was wrong, and is corrected.** The README and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#similar-work) said that we had found no other contract on Stellar that checks the signature of a login. There are several, and one of them, Zarf, has been on the main network since August. Both places name them now. We know of none that does it for a phone number.
- The [note on the curve under the proofs](SECURITY.md#known-and-not-solved-yet) says what one of the authors of the warning has added since.

### 2026-12-24: the guided tour

Seven more AI agents used a local copy of the app, like somebody who sees it for the first time. Three went first, on a screen the size of a phone, one in each language. Four used the copy that came out of that: two on a phone, in Turkish and in Spanish, one as a judge and one as somebody who pays many people. All seven got through the six steps, and all seven had to guess on the way. This is what changed after that.

- **The steps of "See what it can do" that needed it say what they mean.** The step with the two payments says in plain words that one was approved before the change of wallets, that it goes out only now, and why it did not arrive. The one after it says that nobody can pay a number that is off. What is going on is said in one place. A new step comes into view by itself, and on a phone the card shows one step at a time.
- **The stopped payment stays in Activity,** with its link to the public ledger. It was on the card only, and gone with it.
- **The balance names its wallet.** After a change of wallets it is another amount, and nothing said why. Now it says that what you had before is still in your old wallet, and that a wallet made here starts with free test money. What ends after some days is the link of the number, not the number, and the screen says what that means: nobody can pay you on it until you link it again.
- **An amount can be typed.** Press it and type, or go on with plus and minus. Whoever types more than the demo sends is told the most there can be.
- **On a phone, "Continue" stays at the bottom edge of Pay.** The step that is running stays in view while a number is being set up, also over the buttons for Telegram: they lay across the sentence that the number does not come to us.
- **On a phone with a home bar, the words under "Start" can be read.** At the end of the page the strip of paper behind that button also lay over the first line under it, "Use my own phone number", by the height of the home bar. The button worked and nobody could read it. A browser test now has such a bar.
- **Somebody without a number has a way on.** An opened wallet keeps its tabs and its balance after the number is turned off. The tour ends with "Get a new number", and with the way to link a number of one's own.
- **A payment to your own number says what it is.** Its button says "Send $1 to your number". Pay says that you play the payer, with money from our test wallet, and the receipt says that a dollar arrived.
- **Reading how it works does not cost you your list.** How it works and Privacy open beside the app. They took its place, and whoever came back found an empty Activity, and a quick test wallet gone.
- **"Repeat every month" says how often and when before you press it:** every 30 days, up to five more times. Stopping it leaves a line in Activity. When nobody can say whether it was stopped, the payment stays in the list and says that it may still go on. One such payment could be in the list twice, and is there once now. While one is being stopped, the others wait for a moment: a second one that was pressed right after it could fail.
- **A change of wallets that did not go through costs nothing.** When a second change of wallets does not go through, the two payments of the first one are still there to be sent. The balance stays on the screen as well.
- **"Start over" does not leave an empty list.** With a wallet whose passkey gives no secret, "Received" stayed empty when the same wallet was opened again in the same visit. And a wallet that got its test money only at the second try no longer shows $0.00.
- **"Share" copies the text where a browser cannot open the window for it,** for example inside another app. The press did nothing there. On a laptop, "View on Stellar" is written out, where there was only an arrow.
- **Whoever uses a screen reader** is told less often about the same money, and hears that a monthly payment was stopped.
- **In Safari, the switch for the look shows a moon again,** and not a dot.
- **The site answers what they asked.** How it works says what Stellar is, that there is no way to a bank in this demo, and how to pay many people. The answer to whether you have to trust Mergen begins with "Partly". The comparison has a row for a payment that was approved before a change of wallets, and the [payment with two signatures](examples/two-approvals) has a place on the landing page. The page on privacy says what somebody could do who breaks the mathematics behind the proof.
- **In the packages, 0.3.1:** the SDK waits for an account that it has just had made. Several servers stand behind one address of Stellar's test network. One that is a ledger behind says that there is no such account, and the first payment from it failed with that.

### 2026-12-24

Most of this comes from five trial runs of version 0.3.0 by AI agents that had not seen the project before. They cloned it, used the public site, read the code and scored it.

- **The app shows a payment being stopped.** Before a change of wallets, our test wallet approves a payment for the old wallet and keeps it. After the change it sends that one, and then a new one. Stellar stops the first, because it looks the number up again inside the payment. The second arrives in the new wallet. Both have a link to the public ledger. It is a new step in "See what it can do".
- **Monthly payments go out by themselves, and a number can be kept for longer.** "Repeat every month" would have paid nobody: its first payment is due after 30 days, and by then the link of the number has ended, after 7 days or 30. Nothing in the app said so. Now **Keep it longer** on My number makes the link last again: one press for a made-up number, and Telegram's yes once more for a person's own. The pictures stay, and so do the payments that others have set up. Twice a day a [job on GitHub](.github/workflows/orders.yml) makes the payments that are due (`pnpm chain:orders`). Anybody may do that, so it needs no key. When a link ends too early, the receipt and Activity say so beforehand, and a payment that is due says what it waits for: the number, or money. Whoever comes back after the end finds the number where it was, with one button to link it again, or to get a new one when somebody else has it by now.
- **[A practice login](docs/ARCHITECTURE.md#the-practice-login),** for whoever wants to see how a real number is linked without using their own. It is a page of ours that signs like Telegram, with a key that everybody knows. A contract of its own believes it, and the word of that contract counts for a hundred made-up numbers and for no other. The proof, the checks on Stellar and the payments are the real thing. `pnpm chain:practice` shows it, and why the public key does no harm.
- **[A payment that waits for a second signature](examples/two-approvals).** A company's account needs two signatures: the first on Monday, the second on Wednesday, and on Tuesday the supplier moves the number to a new wallet. The example plays it on the test network, with an ordinary payment next to it. The ordinary one goes to the old wallet, and the one with Mergen is refused. The program of the second person compares the payment with the invoice before they sign. The README lists what can spoil a payment while it waits.
- **On a phone, the payment that Stellar stops is on the screen when it happens.** The card with the two payments is under the number there, and whoever pressed the button at the bottom edge saw neither of them. Now the page goes to them by itself. The browser tests had given a phone more room than Safari leaves a page, so they did not notice; they have an iPhone's now.
- **A browser without passkeys can change wallets as well,** for example the one inside another app. A number in a test wallet can move to a second test wallet, so all six steps work there too. Where the browser says that it has no passkeys, "Change wallet" does not offer a wallet that needs one.
- **No page is wider than the narrowest phone.** On a screen of 320 pixels, How it works and the Turkish opening of the app could be pushed sideways. A test opens the pages at that width, in three languages.
- **Pay needs no scrolling.** The number keys fold away once somebody has the number, so "Continue" is on the screen, and "Change" brings them back. A number of one's own is named as such, "Done" leads to the money, and a look-up that failed can be tried again.
- **A number of one's own in a test wallet is linked for one day,** not for 30, and the app says so. Such a wallet is gone with the page, and nobody else could have turned the number off.
- **The next press stays on the screen** while a number is being linked, in a low window too, and the word that money arrived does not cover it. A wallet that comes back without a number is told so. Whoever uses the keyboard or a screen reader goes on from the new screen when a step is done, and not from the top of the page.
- **A dropped connection is not blamed on the device.** When the program that makes the proof does not arrive, the app says that and that trying again helps. The errors of `packages/telegram-proof` tell the two apart.
- **Sharing a number also shares the page to pay it on,** without the number in the link.
- The landing page has a section about a number of one's own, with who gets it and who does not.
- `pnpm dev` starts without waiting for a file of 17 MB from another server. It is fetched in the background, while the app runs already. On Windows it starts the three services as well, and [CI](.github/workflows/ci.yml) starts it there for every change.
- The example [real-number](examples/real-number) takes another made-up number when the first one is in use, and unlinks it also when the payment fails.
- The README compares a number with a name on Stellar, such as `dani.xlm`, and `pnpm chain:proof` runs in a fresh clone against the public site: it builds what it needs by itself. A [job](.github/workflows/demo.yml) runs it several times a day, so we hear about it when the public site stops working.
- [Which wallets can pay a number](docs/INTEGRATE.md#a-wallet-that-takes-namedomain) without knowing Mergen, by their own code, and which cannot.
- **In the packages, 0.3.1:** `claimProvenNumber` takes the length of the link (`days`) and the practice login (`practice`), and tells an account at Telegram without a phone number apart (`not_a_phone`). `Deployment.practice`, `TESTNET_PRACTICE`, `isPracticeNumber` and `PRACTICE_RANGE` are new. With `includeEnded`, `resolvePhone` and `readDirectory` also say who had a number whose link has ended (`was`).
- **Sentences that said more than is so** are corrected on the site, in the app, in the guides and here, in three languages. Many Stellar wallets can pay a number, and not any. A number of one's own in a test wallet is linked for a day, which the menu now says as well. New pictures mean that a number _may_ have a new owner: the same person gets new ones after turning it off. A payment that repeats ends after five times.
- axios 1.22.0 in place of 1.21.1, which a dependency of ours brings along and which has a published vulnerability.

## v0.3.0

A contract vouches for real phone numbers, in place of our number service, and the packages know it.

### 2026-12-23: real phone numbers

- **Our word does not count for a real phone number any more.** The person logs in with Telegram, and their own device makes a zero-knowledge proof about the answer that Telegram has signed. A new contract on Stellar checks Telegram's signature and the proof. The number gets neither to the ledger nor to a server of ours, and no key of ours counts for it. [How it works, what it costs and what is still trusted](docs/ARCHITECTURE.md#proving-a-real-number). It is a trial on the test network, and not for real money: nobody outside has checked it, and the curve under its proofs [has been called insecure](SECURITY.md#known-and-not-solved-yet).
- **Real numbers that were linked since 20 December have to be linked again.** Our number service vouched for those, and its word does not count for a real number any more. Made-up numbers stay as they are.
- **The proof tools are new, and so is the contract.** The first set was Noir 1.0.0-beta.9 and `@aztec/bb.js` 0.87.0, with a checker that was written for those. Every Barretenberg before 5.0.0 checks a proof that hides something without one of the opening claims it needs, which is public since 17 November 2026. By our reading the first set had that gap; we did not try to use it. Now it is Noir 1.0.0, Barretenberg 6.1.0 and, in the contract, the crate `ultrahonk_soroban_verifier` 0.2.0-beta.1. The two contracts for real numbers from earlier on this day are replaced, and what they vouched for counts for nothing: whoever linked a real number with them links it again. A proof has 9,536 bytes where it had 16,224, and a browser fetches about 23 MB once, where it was about 13 MB. [What is known about the new set](SECURITY.md#known-and-not-solved-yet).
- **Longer names fit.** Telegram's signed answer may have up to 1,792 letters, where it was 768: room for a full name of about 420 plain letters, or about 70 outside ASCII. A longer answer is refused with a clear message, before anything is started.
- **The pretend Telegram writes its answers in the shape of the real one,** with made-up values, so the tests run on what Telegram sends: also names with letters outside ASCII, and long ones.
- **Tried with the real Telegram before it went public,** once, on 23 December 2026: its own answer, a proof made on a laptop, a link that the contract of the public site took for a new wallet, and the link turned off again.
- **Where the browser opens no window for Telegram,** which an ad blocker can cause, the app shows a link that opens Telegram in a new tab.
- **All the callers of one IPv6 /48 together get what ten callers get** from the services that answer about numbers. One /64 was one caller already, and many hosts hand a single customer a /48.
- **The number service cannot vouch for a real number.** `GET /v1/options`, `POST /v1/numbers/telegram/start` and `POST /v1/numbers/telegram` are gone, and so is the setting `TELEGRAM_CLIENT_ID`. It signs vouchers for made-up numbers and for nothing else. The new setting `TELEGRAM_ATTESTER` names the contract whose word counts for the real ones.
- After an unlink, the app asks the number service and the wallet address service about made-up numbers only. It looks a person's own number up without telling anybody which one it is.
- The page "How it works" answers two more questions, in three languages: whether anybody has to trust us, and what leaves the device. The guides have a section about a number of your own.
- `pnpm chain:telegram` shows the whole way on the test network, with a pretend Telegram, and what the contract refuses. `pnpm circuit:check` compares the circuit in this repository with the one that the contract checks, and CI does that for every commit.
- The example [real-number](examples/real-number) links a number with a pretend login, and somebody else pays it. It runs in this repository only.

**Packages** (0.3.0, on npm), published from this repository by its release workflow, as 0.2.3 was

- Older versions do not know the new way. They do not find a number that was linked like this, and they still go by our word for real numbers.
- `@mergenpay/sdk`: `startNumberProof` asks nobody any more and gives a `salt`. `claimProvenNumber` takes that and a function that makes the proof (`makeProof`), and can end with `no_proof`. `Deployment.telegram` names the contract, and `vouchingFor` says whose word counts for a number. With an `attester` of your own, everything stays as it was.
- `@mergenpay/core`: a record says who vouches for it (`RecordView.attester`), and `deriveNumberIdentifier` makes the identifier that has the number inside.
- `@mergenpay/mcp`: real and made-up numbers cannot share a budget, because a budget goes by one attester. The setup says so before it makes anything.

### 2026-12-23

- **The first screen says what is new here.** Its heading was about paying a phone number. It now says that you get paid by phone number even after you change wallets, and that payments with Mergen never go to your old wallet. The three languages, the pictures for shared links and the opening of the README say the same.
- **[gaian-qr](examples/gaian-qr) has run in Gaian's sandbox,** from start to end. Ten test dollars came to a made-up number, and the wallet behind it paid a PIX code with 4.79 of them: [the payment on Stellar](https://stellar.expert/explorer/testnet/tx/77cab984363b3534a7506dc375cd5e9b5053af15b2c125b3cdbb8c010585e7f5). Gaian found it there and completed the order. The landing page, the README and the guide say so. The shop's money is simulated.

## v0.2.3

The rest of the fix for payments that follow each other closely, and two examples with other companies.

### 2026-12-23: the packages

**Packages** (0.2.3, on npm), published from this repository by its release workflow, as 0.2.2 was

- `@mergenpay/sdk`, `@mergenpay/cli` and `@mergenpay/mcp` have the fixes below. `@mergenpay/core` and `@mergenpay/passkey` did not change. The five always have the same version.
- `npx @mergenpay/mcp stop` asks Stellar whose budget it takes away. With a key that an unfinished setup had left behind, it failed each time and the budget stayed.
- `npx @mergenpay/mcp setup --from` takes an address and nothing else. A secret key that was typed there by mistake came back in the error message. And when somebody pastes something else than the signed transaction, `setup` and `stop` say what is wrong with it.
- `payment_status` says that the network fee is gone after a payment that failed in its ledger. The README and the types of `@mergenpay/sdk` say it too, and so does the node-payout example.

### 2026-12-22, night

- **Two examples with other companies,** for the test network, and a section on the landing page that shows them. In [fystack-payout](examples/fystack-payout), a business pays a list of phone numbers from a custody wallet at Fystack. Its payments can wait for somebody's approval, so the program reads each number again while it waits, and running it again never pays twice. In [gaian-qr](examples/gaian-qr), money that came to a phone number pays a shop's QR code in Brazil through Gaian. The program reads the transaction that Gaian asks for before it signs it. That half had not run against Gaian's sandbox when this version came out.
- **The second of two payments in a row** goes through even when the server that simulates it has not seen the first one. Before, an assistant's second payment could fail in its ledger, and the fee was gone. And a wallet that had just got its dollars could hear that the recipient cannot receive them. The SDK now remembers the newest ledger with a transaction of its own, and simulates again while a server is behind it. It waits up to one ledger's time for that.
- **"Nothing was sent" is said only when nothing was sent.** After a payment that failed in its ledger, the command line tool and the MCP server say "Not paid": the network fee is gone. And when one of the two wallets cannot hold the asset, they no longer blame the recipient's.
- `npx @mergenpay/mcp stop` also takes away a budget that was made with `--from`: the person's own wallet signs that, as it did for the setup.
- `examples/run.mjs` gives the copy that it runs a link to an example's key, and never copies the key.

## v0.2.2

A fix for payments that follow each other closely, and what changed on the site since 0.2.1.

### 2026-12-22: the packages

**Packages** (0.2.2, on npm), published from this repository by its release workflow, as 0.2.1 was

- `@mergenpay/sdk` has the fix below, for a payment right after another transaction of the same wallet. `@mergenpay/cli` and `@mergenpay/mcp` get it from there.
- `@mergenpay/sdk` exports `freshAccount`: the account for a transaction that an app builds itself and sends with `submitSigned` or `submitPayment`.
- `submitSigned` of `@mergenpay/sdk`, called again with a signed transaction that a ledger has already taken, says what became of it. Before, it could answer as if nothing had been sent.
- `@mergenpay/sdk` takes the `Keypair` of a program that uses `require()` for a key, as the README promises.
- `@mergenpay/core` and `@mergenpay/passkey` did not change. The five always have the same version.

**The repository**

- `pnpm audit` is clean again: axios and es-toolkit have the patched versions for two advisories of this day. Neither is part of the five packages.

### 2026-12-21

- **A payment right after another transaction of the same wallet** no longer ends in "The payment did not go through" because of its sequence number. Stellar's servers can be a ledger apart, and the one that answered next could still give out a number that was used up. `@mergenpay/sdk` now remembers the last number of each account, asks again while a server is behind, and hands over the same signed payment again when a server that is behind refuses it. The service that starts standing orders does the same.
- `pnpm chain:verify`, on a machine without Rust and without a local build, points to the same comparison in CI.
- The browser tests run from start to finish on one computer. They ask for 33 made-up numbers, and the local service gave out 30 an hour; it gives 100 now, and a host still 30.

### 2026-12-20, evening

- **A number of your own on the public site.** It has a Telegram bot of its own now, so a person can prove a real number there and link it for 30 days. The demo numbers stay as they were.
- After a reload, Activity offers to open the wallet that is closed on this device, with the button of the welcome-back screen.
- On a phone the toast sits where it covers nothing: at the bottom, and at the top on the first screen or while a tray is open.
- A clean visit prints no failed request in the browser's console. A wallet made in the app is funded before anything reads it, and the app's own question to the address service gets 200 and `{"linked":false}` for a number that is not linked. Wallets that ask with GET still get the standard 404.
- The films on the landing page show the app as it is now, in English, Spanish and Turkish.

## v0.2.1

On Stellar's main network, and then a review of the documents, the packages, the site and the app.

### 2026-12-20: a review of the whole project

**Packages** (0.2.1, on npm)

- Published from this repository by the workflow "Release the packages", with no token stored anywhere. npm shows on each package's page which commit and which run built it.
- `@mergenpay/cli` and `@mergenpay/mcp`: the help and the messages name the command as people type it, `npx @mergenpay/cli` and `npx @mergenpay/mcp`. Both answer `--version`.
- `@mergenpay/cli`: the help lists `--local` and `--attester` under `find`. `@mergenpay/mcp`: an option it does not know gets the help, not a message from Node's parser.
- `@mergenpay/core`: the Spanish name of 🥐 is "croissant". The comments on the published test keys name the texts the keys were really made from.
- The READMEs: which functions of the SDK throw, the warning of the passkey package as a plain quote, the wallet line of the command line, and that the libraries are ES modules only.
- The first program of the integration guide also compiles as TypeScript.

**The site and the app**

- A new wallet shows what is in it once, when the figure is final. Before, the card showed the test XLM first and moved by several hundred dollars a moment later, when part of it had become test dollars.
- The words, corrected in each language after a review by AI agents. Spanish: a link "ends by itself", a monthly payment "follows the person", Stellar draws the pictures "at random", and the country list is Latin America's. Turkish: a message that said "go back" now says which account to switch to, "the link" no longer also means the internet connection, and the pictures are drawn by lot. English: no contractions in messages, and one name for each thing.
- A link to a Spanish or a Turkish page is previewed with a picture in that language.
- An address with capital letters, such as `/Privacy`, shows the not-found page that the host announces. `/favicon.ico` exists.
- A payment that arrived before the page was opened is not announced a second time, and the guide names the right next step while a number is off.
- On a phone, the three small actions under the number keep their icons in one line when a label wraps, and the band behind the Start button ends softly.
- Under the film on the landing page, a link to the whole story.

**Checks**

- "The code on Stellar is this code" is a job of its own in CI and has to pass. It runs on a Mac with Apple silicon, the kind of machine that built the deployed contracts. On Linux, `directory` and `mandate` come out as other bytes from the same source; there `pnpm chain:verify` now says that it cannot compare them, and confirms the rest.
- `pnpm audit` finds no known vulnerability. The wallets of the wallet kit that the app does not offer are left out of the install, and three unused dependencies are gone.
- `pnpm lint` also checks React's rules of hooks.
- The check of the main network tries a second time before it reports a failure.

**The hosts and the repository**

- Both hosts run on Node 24, the version the tests use, and send a permissions policy. The main-network host sends its own strict headers; it had the demo's.
- A code of conduct, forms for a bug and for an idea, and the licence of the flags beside them.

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
- An amount in a currency that writes its sign like the dollar's (pesos, Canadian dollars) is written with its letters beside the dollars, as in "about MXN 92.59". In Spanish the dollar itself is written the way each country writes it, US$ in Colombia and USD in Mexico: `$` alone means the peso there.
- The footer and the README link to the news on X.
- The code is in folders by what a person does (`features`), with the state apart (`state/machine`, `state/effects`, `state/wallets`).

**Packages** (0.2.0, on npm under [`@mergenpay`](https://www.npmjs.com/org/mergenpay) since 19 December; `@mergen` belongs to somebody else)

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

**The main network, prepared** (launched on 19 December, see the top)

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
