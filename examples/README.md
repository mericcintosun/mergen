# Examples

Small programs that use Mergen the way an app of yours would: from the published packages, on Stellar's **test network**, with made-up numbers and test money.

| Example                          | What it shows                                                                                             | Needs                            |
| -------------------------------- | --------------------------------------------------------------------------------------------------------- | -------------------------------- |
| [quickstart](quickstart)         | The shortest payment: one dollar to the sample number                                                     | Nothing                          |
| [web-vanilla](web-vanilla)       | One page that pays a phone number from most Stellar wallets in the browser                                | A wallet set to the test network |
| [node-payout](node-payout)       | Pays a list of numbers from a file, and notices when somebody else has one of them                        | Nothing                          |
| [standing-order](standing-order) | The same amount to the same person every week, which follows them to another wallet                       | Nothing                          |
| [two-approvals](two-approvals)   | A company payment that waits for a second signature, while the supplier's number moves to a new wallet    | Nothing                          |
| [own-numbers](own-numbers)       | An app that links its own users' numbers, with its own key                                                | Nothing                          |
| [contract-claim](contract-claim) | Another contract that uses the directory: one gift for each phone number                                  | Nothing                          |
| [real-number](real-number)       | Somebody links their own number, and a contract checks it. The login is a pretend one                     | This repository                  |
| [mcp](mcp)                       | An AI assistant that pays people by number, within a budget that Stellar enforces                         | Nothing                          |
| [gaian-qr](gaian-qr)             | Money paid to a phone number, spent at a shop's QR code in Brazil through Gaian, outside the pay contract | A Gaian sandbox key in `.env`    |
| [fystack-payout](fystack-payout) | Pays numbers from a custody wallet at Fystack, outside the pay contract                                   | A Fystack sandbox key in `.env`  |
| [python](python)                 | The same payment without any package of ours: one HTTP request, one contract call                         | Python 3.9 and `stellar-sdk`     |

Each folder is a project of its own: copy it out, `npm install`, `npm start` (python: `pip install stellar-sdk`, `python pay.py`). Only real-number stays here, because the program that makes its proof is not on npm yet.

From a checkout of this repository you can run them against the code as it is here, without npm:

```sh
node examples/run.mjs node-payout --dry-run
```

`run.mjs` packs the packages as npm would, installs them into a copy of the example in a temporary folder, and runs it there. CI installs them in the same way for every pull request and every push to main, and runs the seven that need no wallet. A run that fails there is in the log and does not stop anything, because the test network can be down. gaian-qr and fystack-payout need a key of another company, so CI runs only their tests. It does not run real-number and python.
