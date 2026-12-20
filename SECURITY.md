# Security

Mergen is a prototype on **Stellar's test network**, with test money. **Nothing in this repository has been audited**: not the contracts, not the cryptography, not the wallet. Do not use any part of it with real funds. Two of its contracts, the directory and pay, also run on Stellar's main network with one made-up number, put there by hand ([scripts/mainnet](scripts/mainnet/README.md)); that changes none of this.

Only the `main` branch is maintained.

- [Reporting a problem](#reporting-a-problem)
- [What is protected, and against whom](#what-is-protected-and-against-whom)
- [What is not protected](#what-is-not-protected)
- [What counts as a security problem](#what-counts-as-a-security-problem)

## Reporting a problem

Use GitHub's private vulnerability reporting: open the **Security** tab of this repository and choose **Report a vulnerability**. Only the maintainers can read the report.

Please do not open a public issue for something that could be used against a person or against the running demo.

A useful report says what you did, what happened, what you expected instead, and how to repeat it: a command, a request, or a transaction on the test network.

## What is protected, and against whom

How each part works is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). In short:

| Somebody who…                                            | Cannot                                                       | Because                                                                                                                                                         |
| -------------------------------------------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| reads the public record on Stellar                       | see a phone number, or find one from a wallet                | The record has an identifier. Making one from a number needs a secret key (in the demo; [not in the sandbox](#what-is-not-protected))                           |
| runs the blind lookup service, or listens to it          | learn which number was looked up                             | It gets a point that looks random. A wrong answer fails a check against the public key and is not used                                                          |
| holds the attester's key, or steals it                   | move a live number to somebody else, or choose the pictures  | Only the owner can move it. If the attester deletes a record first, the number is reserved for its owner for up to 7 days, and whoever gets it has another mark |
| has a payment that was signed before an unlink or a move | collect it                                                   | The pay contract looks the number up again when the payment runs                                                                                                |
| gets the number after its owner gave it up               | look like the old owner to somebody who paid them before     | Another person has another mark. Standing orders and budgets pay nobody                                                                                         |
| triggers a standing order that is not theirs             | change who is paid or how much, or make it pay twice         | The contract has the rule. It pays once in each period, and whoever triggers it picks only the moment. It refuses an order that is not due                      |
| takes over an AI assistant, or copies its key            | pay anybody who is not in the budget, or more than it allows | The budget is a rule in a contract, and not a sentence in a prompt                                                                                              |
| is a wallet extension that answers with something else   | put another payment in the place of the one that was built   | Only a signature is taken from its answer, and only if it fits that transaction, account and network                                                            |
| runs the Stellar server the app asks                     | send the money to another wallet, or charge an absurd fee    | The contract compares the wallet shown with the real one. No fee above 1 XLM (3 for an order) is signed. A smart wallet approves only the call that is sent     |
| copies the files of a person's browser                   | read their number, or open their wallet                      | The app keeps one sealed note and the name of a passkey. The passkey opens both, and it asks for the person                                                     |
| writes something nasty into a payment's note             | run it on a screen                                           | A note is shown as plain text, without marks that reorder it, and never as a link                                                                               |

## What is not protected

**By design**

- **Anybody who knows a number can find the wallet behind it.** That is what the product does.
- **Payments are public.** Everybody can see on Stellar which wallet paid which, how much, and the note. Somebody who knows your number can see what its wallet receives.
- **You trust the attester for numbers that nobody has linked.** It can vouch for the wrong wallet. There is one attester, and it is ours. The contracts allow several, and a payer's app chooses whose word counts.
- **A proof is about one moment.** Telegram says that an account is bound to a number, and not who holds the SIM card today. A real number is therefore linked for 30 days and has to be proved again.

**Today**

- **In the sandbox, identifiers hide nothing.** Its lookup key is a published test key, so anybody can compute the identifier of any number. The sandbox is for development, with made-up numbers.
- **In the demo, one secret hides the numbers.** Whoever gets the lookup key can work out which numbers are linked, by trying them all. Somebody without it can only ask our services about one number after the other, and [they answer one client at most 2,000 times a day](docs/ARCHITECTURE.md#limits-on-callers). That is slow, and not impossible for somebody with many networks.
- **An open phone is an open wallet.** Somebody who can unlock a person's device, or who takes it while it is unlocked, can pay, move the number to a wallet of their own, and turn it off. After such a move the pictures stay the same, and a payer is only told that the wallet is new.
- **A deleted passkey is a lost wallet.** So is a passkey on a device that is gone, unless it was copied to another one. Nobody can bring it back, and we cannot either.
- **A smart wallet's approval lasts as long as the Stellar server says.** It approves one call, the one that is being sent, and that approval works once. But the ten minutes it is good for are counted from the ledger number that the server names. A dishonest server could name a much later one, keep a payment that the person approved and thought had failed, and send it weeks or months afterwards. An ordinary account signs a transaction with an end time of its own, and is not affected.
- **A smart wallet's address can be taken before the wallet is made.** The address follows from the passkey by a public rule. Somebody who sees a wallet on its way can put a contract of their own there first. One that names another key is refused. One that was handed over to the right key afterwards is taken for the wallet, and [what it did before is not checked](packages/passkey/README.md#how-it-finds-the-wallet-and-what-it-checks): it could have given a stranger a right to its money.
- **A smart wallet rests on code that nobody outside has audited.** It is what a passkey gets that cannot open an ordinary account: a contract by OpenZeppelin, whose code is newer than its audit, and [smart-account-kit](packages/passkey/README.md#what-is-audited-and-what-is-not), which has had none.
- **A script inside the page could use the wallet.** For up to 90 seconds after the wallet was made or opened, it would not even have to ask. The content security policy allows no scripts from anywhere else. A second header closes the camera, the microphone, the location, the payment request and USB to every page.
- **The pictures are as honest as the server they were read from.** The pay contract compares the wallet, and not the mark. A dishonest Stellar server could show the pictures of the person before to somebody who pays a number that has changed hands. Standing orders and budgets compare the mark on Stellar itself.
- **A plain payment is not checked again.** A wallet that uses the standard address lookup (SEP-0002) can still pay an address it looked up before an unlink. It shows no pictures either.
- **A standard address lookup carries the number in a URL**, because the standard says so. This code does not write it down. The host keeps a request log of its own, which can hold it. Our own app asks with a POST.
- **Limits on callers are in the memory of each running copy.** They start again when it does.
- **Contracts are stored for a limited time**, and the test network is reset from time to time.

## What counts as a security problem

- **The contracts** ([contracts](contracts/README.md)). Creating, changing, moving or removing a record without the approvals it needs. Keeping or choosing a mark that should be new. Making `resolve` return a record that has ended, was removed, or belongs to an attester the reader did not name. Making `pay` move money when one of its checks should have failed. Making the mandate contract take more than a rule allows, pay somebody else, or pay after `stop`.
- **The packages** ([packages](packages)). Using a blind answer that does not fit the public key. Using a voucher for another owner, number or contract. Accepting a wallet's answer that is another transaction, or a signature by another account or for another network. Getting a key or a sealed text out of `@mergenpay/passkey` without the passkey.
- **The services** ([services](services)). A number, an identifier or a key in a log or in an answer where it does not belong. Linking a real number without a fresh answer of Telegram's for that wallet. A miss of the wallet address service that can be told from another miss.
- **The web app** ([apps/web](apps/web/README.md)). A phone number in a URL, a title, a cookie, or in the browser's storage in a form that can be read. A key that leaves memory. A script that runs from a note or from any other input.
- **The repository.** A secret that was committed.

Please leave these out:

- Load tests and denial of service, against the demo, Stellar's test network or anybody else.
- Problems that need a device, a browser or a wallet that is already taken over.
- A flaw in a dependency that cannot be used through this code. Please report that one to its authors.
