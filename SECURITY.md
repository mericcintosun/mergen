# Security

Mergen is a prototype on **Stellar's test network**, with test money. **Nothing that we wrote has been audited**: not the contracts, not the circuit, not the cryptography, not the wallet. Of the code by others, [some has been](#what-is-audited-and-what-is-not). Do not use any part of it with real funds. Two of its contracts, the directory and pay, also run on Stellar's main network with one made-up number, put there by hand ([scripts/mainnet](scripts/mainnet/README.md)); that changes none of this.

Only the `main` branch is maintained.

- [Reporting a problem](#reporting-a-problem)
- [What is protected, and against whom](#what-is-protected-and-against-whom)
- [What is not protected](#what-is-not-protected)
- [What is audited, and what is not](#what-is-audited-and-what-is-not)
- [Known, and not solved yet](#known-and-not-solved-yet)
- [What counts as a security problem](#what-counts-as-a-security-problem)

## Reporting a problem

Use GitHub's private vulnerability reporting: open the **Security** tab of this repository and choose **Report a vulnerability**. Only the maintainers can read the report.

Please do not open a public issue for something that could be used against a person or against the running demo.

A useful report says what you did, what happened, what you expected instead, and how to repeat it: a command, a request, or a transaction on the test network.

## What is protected, and against whom

How each part works is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). In short:

| Somebody who…                                               | Cannot                                                                       | Because                                                                                                                                                                                                                                           |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| reads the public record on Stellar                          | see a phone number, or find one from a wallet                                | The record has an identifier. Making one from a number needs a secret key (in the demo; [not in the sandbox](#what-is-not-protected)). The link of a real number also leaves Telegram's signature and a proof there, and neither shows the number |
| runs the blind lookup service, or listens to it             | learn which number was looked up                                             | It gets a point that looks random. A wrong answer fails a check against the public key and is not used                                                                                                                                            |
| runs our services, which is us                              | link a real number, move one, or learn it when it is linked                  | A contract without an owner or a key checks Telegram's signature and a proof that the person's device made. Our number service cannot sign for a real number, and none of our services is told it                                                 |
| holds the attester's key, or steals it                      | link a real number, move a live one to somebody else, or choose the pictures | The key counts for made-up numbers only. There, only the owner can move a number. If the attester deletes a record first, the number is reserved for its owner for up to 7 days, and whoever gets it has another mark                             |
| copies what Telegram has signed, or a proof from the ledger | link that number to a wallet of their own                                    | Both are for one wallet, on one network, with one contract, and count for 15 minutes. That wallet has to approve as well                                                                                                                          |
| takes over somebody's Telegram account                      | take their number while it is linked                                         | A live link ends only by its own wallet, or by time                                                                                                                                                                                               |
| has a payment that was signed before an unlink or a move    | collect it                                                                   | The pay contract looks the number up again when the payment runs                                                                                                                                                                                  |
| gets the number after its owner gave it up                  | look like the old owner to somebody who paid them before                     | Another person has another mark. Standing orders and budgets pay nobody                                                                                                                                                                           |
| triggers a standing order that is not theirs                | change who is paid or how much, or make it pay twice                         | The contract has the rule. It pays once in each period, and whoever triggers it picks only the moment. It refuses an order that is not due                                                                                                        |
| takes over an AI assistant, or copies its key               | pay anybody who is not in the budget, or more than it allows                 | The budget is a rule in a contract, and not a sentence in a prompt                                                                                                                                                                                |
| is a wallet extension that answers with something else      | put another payment in the place of the one that was built                   | Only a signature is taken from its answer, and only if it fits that transaction, account and network                                                                                                                                              |
| runs the Stellar server the app asks                        | send the money to another wallet, or charge an absurd fee                    | The contract compares the wallet shown with the real one. No fee above 1 XLM (3 for an order) is signed. A smart wallet approves only the call that is sent                                                                                       |
| copies the files of a person's browser                      | read their number, or open their wallet                                      | The app keeps one sealed note and the name of a passkey. The passkey opens both, and it asks for the person                                                                                                                                       |
| writes something nasty into a payment's note                | run it on a screen                                                           | A note is shown as plain text, without marks that reorder it, and never as a link                                                                                                                                                                 |

What this table says about real numbers is how it is built. It holds as long as the contract lets no false proof through, and [today we cannot promise that](#known-and-not-solved-yet).

## What is not protected

**By design**

- **Anybody who knows a number can find the wallet behind it.** That is what the product does.
- **Payments are public.** Everybody can see on Stellar which wallet paid which, how much, and the note. Somebody who knows your number can see what its wallet receives.
- **You trust Telegram for real numbers.** It says who has which one, and nobody would notice a wrong answer. Nobody has to trust us for that. [Who can still cheat, and who cannot](docs/ARCHITECTURE.md#who-can-still-cheat-and-who-cannot-any-more) is a list of its own.
- **You trust our attester for made-up numbers that nobody has linked.** It could vouch for the wrong wallet. The contracts allow several attesters, and a payer's app chooses whose word counts.
- **You trust the page at the moment of linking.** A dishonest one could ask Telegram for an answer for another wallet than the one it shows. Telegram answers only to our own page, so that would have to be us, or somebody who took the page over.
- **Telegram can find out which wallet its user linked.** It knows the answer that it signed, and its SHA-256 is on the ledger.
- **A login is about one moment.** Telegram says that an account has a number, and not who holds the SIM card today. A real number is therefore linked for 30 days, and then the person logs in again.
- **The link of a real number ends only through its own wallet, or with time.** The contract for real numbers can link, and nothing else: a newer answer from Telegram does not take the place of a link that is there. So after a lost wallet, or when a number has changed hands, the number stays with the old wallet for up to 31 days. Its new holder cannot take it sooner, and until then payments to the number go to the old wallet. The same is true when somebody got into a person's Telegram account and linked the number first.
- **A real number can have more than one identifier.** With a wrong secret, a person gets another one for their own number, which nobody looks for. That is harmless for payments. A contract that gives something once for each number must not take the word of the contract for real numbers.

**Today**

- **In the sandbox, identifiers hide nothing.** Its lookup key is a published test key, so anybody can compute the identifier of any number. Its Telegram is a pretend one with a public key, so anybody can link any number there. The sandbox is for development, with made-up numbers.
- **In the demo, one secret hides the numbers.** Whoever has the lookup key can work out which numbers are linked, real ones too, by trying them all. They cannot make a link with it. Somebody without it can only ask our services about one number after the other, and [they answer one client at most 2,000 times a day](docs/ARCHITECTURE.md#limits-on-callers). That is slow, and not impossible for somebody with many networks.
- **An open phone is an open wallet.** Somebody who can unlock a person's device, or who takes it while it is unlocked, can pay, move the number to a wallet of their own, and turn it off. After such a move the pictures stay the same, and a payer is only told that the wallet is new.
- **A deleted passkey is a lost wallet.** So is a passkey on a device that is gone, unless it was copied to another one. Nobody can bring it back, and we cannot either.
- **A smart wallet's approval lasts as long as the Stellar server says.** It approves one call, the one that is being sent, and that approval works once. But the ten minutes it is good for are counted from the ledger number that the server names. A dishonest server could name a much later one, keep a payment that the person approved and thought had failed, and send it weeks or months afterwards. An ordinary account signs a transaction with an end time of its own, and is not affected.
- **A smart wallet's address can be taken before the wallet is made.** The address follows from the passkey by a public rule. Somebody who sees a wallet on its way can put a contract of their own there first. One that names another key is refused. One that was handed over to the right key afterwards is taken for the wallet, and [what it did before is not checked](packages/passkey/README.md#how-it-finds-the-wallet-and-what-it-checks): it could have given a stranger a right to its money.
- **A smart wallet rests on code that nobody outside has audited.** It is what a passkey gets that cannot open an ordinary account: a contract by OpenZeppelin, whose code is newer than its audit, and [smart-account-kit](packages/passkey/README.md#what-is-audited-and-what-is-not), which has had none.
- **A script inside the page could use the wallet.** For up to 90 seconds after the wallet was made or opened, it would not even have to ask. The content security policy allows no scripts from anywhere else. A second header closes the camera, the microphone, the location, the payment request and USB to every page.
- **The pictures are as honest as the server they were read from.** The pay contract compares the wallet, and not the mark. A dishonest Stellar server could show the pictures of the person before to somebody who pays a number that has changed hands. Standing orders and budgets compare the mark on Stellar itself.
- **A plain payment is not checked again.** A wallet that uses the standard address lookup (SEP-0002) can still pay an address it looked up before an unlink. It shows no pictures either. It takes the address from our wallet address service and checks nothing on Stellar itself, so it has to trust that service, for real numbers as well.
- **A standard address lookup carries the number in a URL**, because the standard says so. This code does not write it down. The host keeps a request log of its own, which can hold it. Our own app asks with a POST.
- **Limits on callers are in the memory of each running copy.** They start again when it does.
- **Contracts are stored for a limited time**, and the test network is reset from time to time.

## What is audited, and what is not

| Part                                                                                                                       | Who made it                | Audited                                                                                                                             |
| -------------------------------------------------------------------------------------------------------------------------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Our contracts, with the check of Telegram's signature                                                                      | We                         | No. The signature check gets all 257 cases of Project Wycheproof for its kind of key right                                          |
| The circuit ([circuits/telegram-number](circuits/telegram-number/src/main.nr)): what a proof about Telegram's answer shows | We                         | No                                                                                                                                  |
| The checker of those proofs ([contracts/vendor/ultrahonk](contracts/vendor/ultrahonk/NOTICE))                              | Nethermind                 | By OpenZeppelin, in August 2026. That audit is about proofs that hide nothing                                                       |
| The part of the checker that lets a proof hide something (`src/zk.rs`)                                                     | Perch                      | **No.** It is the part that our proofs go through                                                                                   |
| The SHA-256 inside the circuit ([circuits/vendor/sha256](circuits/vendor/sha256/NOTICE))                                   | The Noir project           | We know of no audit                                                                                                                 |
| Noir and Barretenberg, which turn the circuit into what is proved                                                          | Aztec and the Noir project | A beta version and an older one, pinned, with [known mistakes](#known-and-not-solved-yet). The checker fits these two and no others |
| The packages, the services and the app                                                                                     | We                         | No                                                                                                                                  |
| The smart wallet's contract, and the kit that puts its approvals together                                                  | OpenZeppelin, Stellar      | [Only an earlier version of the first](packages/passkey/README.md#what-is-audited-and-what-is-not)                                  |

That is why real numbers are on the test network only. There is a second reason.

## Known, and not solved yet

**The proofs for real numbers are not safe enough for anything of value.** Two things are known about what they are made with:

- **The tools are from May 2025.** The checker in the contract fits Barretenberg 0.87.0 and no other version. Mistakes have been found there since, and are corrected in newer versions only. In March 2026 Aztec reported [one that is critical for Noir](https://aztec.network/blog/critical-vulnerability-in-alpha-v4), the language of our circuit. Public reports name another one, in how the versions before 5.0.0 check a proof that hides something. Ours is such a proof, and our checker follows the old version.
- **The curve is BN254.** The proofs stand on it, and so does Stellar's part of the check. On 6 December 2026 the Ethereum Foundation [advised to treat it as insecure](https://blog.ethereum.org/2026/12/06/bn254-security-warning). As far as is publicly known, no attack on it works in practice yet.

We have not found out which of these reach our contract. So we go by the worst case: **somebody who knows how could get a false proof past it.** What that would mean:

- A real number that nobody has linked could lead to a wrong wallet, for up to 31 days.
- A number that is linked could not be taken. A live link ends only by its own wallet, or by time.
- Made-up numbers and the main network have nothing to do with it. They do not use these proofs.

To solve it takes newer tools, a checker that fits them, a new contract, and new links. Until then, a real number here is for trying out.

## What counts as a security problem

- **The contracts** ([contracts](contracts/README.md)). Creating, changing, moving or removing a record without the approvals it needs. Keeping or choosing a mark that should be new. Making `resolve` return a record that has ended, was removed, or belongs to an attester the reader did not name. Making `pay` move money when one of its checks should have failed. Making the mandate contract take more than a rule allows, pay somebody else, or pay after `stop`.
- **Real numbers** ([circuit](circuits/telegram-number/src/main.nr), [contract](contracts/telegram-attester/src/lib.rs), [checker](contracts/vendor/ultrahonk)). Linking a number without a fresh answer of Telegram's for that number, that wallet and our bot. Making the contract approve anything but one link. Learning the number, the person's Telegram id or the salt from what is on the ledger.
- **The packages** ([packages](packages)). Using a blind answer that does not fit the public key. Using a voucher for another owner, number or contract. Sending a number, Telegram's answer or its salt to anybody while a real number is linked. Accepting a wallet's answer that is another transaction, or a signature by another account or for another network. Getting a key or a sealed text out of `@mergenpay/passkey` without the passkey.
- **The services** ([services](services)). A number, an identifier or a key in a log or in an answer where it does not belong. A voucher for a number that is not a made-up one. A miss of the wallet address service that can be told from another miss.
- **The web app** ([apps/web](apps/web/README.md)). A phone number in a URL, a title, a cookie, or in the browser's storage in a form that can be read. A key that leaves memory. A script that runs from a note or from any other input.
- **The repository.** A secret that was committed.

Please leave these out:

- Load tests and denial of service, against the demo, Stellar's test network or anybody else.
- Problems that need a device, a browser or a wallet that is already taken over.
- A flaw in a dependency that cannot be used through this code. Please report that one to its authors.
