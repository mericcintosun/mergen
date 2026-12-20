# @mergenpay/passkey

A Stellar account that opens with Face ID, a fingerprint or a screen lock. No secret words to write down, no password, nothing stored in the page or on a server. ES modules only, with types.

It is an ordinary account (an address that starts with `G`), so every Stellar wallet can pay it, and it can be paid by phone number with [@mergenpay/sdk](https://github.com/mericcintosun/mergen/tree/main/packages/sdk). It needs no contract, and no service to send its transactions.

Some passkeys cannot open such an account. For those there is a second kind with the same passkey: [a smart wallet](#a-smart-wallet-for-the-other-passkeys), which is a contract on Stellar.

> **Warning: the passkey is the wallet.** Somebody who deletes it, or loses every device it is on, loses the account for good. Nobody can bring it back, and we cannot either. Use it for a demo, a first wallet or small amounts, say this on the screen where the wallet is made, and make it easy to move to another wallet. The package is not audited.

## Use it

```sh
npm install @mergenpay/passkey @stellar/stellar-sdk
```

```ts
import { PasskeyError, createPasskeyWallet, openPasskeyWallet } from "@mergenpay/passkey";

// On a button press. The browser asks twice: to make the passkey, and to see that it opens.
const wallet = await createPasskeyWallet({ name: "Example wallet", sessionMs: 60_000 });
wallet.address; // "G…": put money in it, then it exists

await wallet.sign(transaction); // within the session: no more prompts
localStorage.setItem("number", await wallet.seal("+447700900100"));

// Another day. Nothing has to be remembered: the browser lists this site's passkeys.
const again = await openPasskeyWallet();
again.address === wallet.address; // true
await again.unseal(localStorage.getItem("number")!); // "+447700900100"
await again.sign(transaction); // asks for the passkey, signs, forgets the key
```

It signs for the **test network** unless you pass `networkPassphrase`, and refuses a transaction for any other network.

### With other code

| You have                                              | Pass it                              |
| ----------------------------------------------------- | ------------------------------------ |
| `@mergenpay/sdk` (the owner of a number)              | `asOwner(wallet)`                    |
| A wallet kit, or `contract.Client` of the Stellar SDK | `asStellarWallet(wallet)` (SEP-43)   |
| A contract call that somebody else sends              | `wallet.signAuthEntry(entry, { … })` |
| Your own transaction                                  | `wallet.sign(transaction)`           |

### When it does not work

Every failure is a `PasskeyError` with a `reason`. Nothing was signed and no wallet was handed over.

| `reason`      | What happened                                               | What to offer                                |
| ------------- | ----------------------------------------------------------- | -------------------------------------------- |
| `cancelled`   | The prompt was closed or ran out of time                    | Try again                                    |
| `no_prf`      | The app that keeps the passkey cannot make a wallet from it | A smart wallet. Trying again will not help   |
| `unsupported` | No passkeys in this browser or device                       | Another kind of wallet                       |
| `not_found`   | No passkey of this site was found here                      | Make a wallet, or use the device that has it |
| `blocked`     | The browser refused without asking                          | Ask again after a press on the page          |
| `busy`        | Another passkey prompt is open                              | Wait for it                                  |
| `exists`      | A passkey from `exclude` is on this device already          | Open that one                                |
| `offline`     | Stellar could not be asked (smart wallets only)             | Try again                                    |

**When `error.credentialId` is set**, the passkey was made and only the check after it is missing. Show a button that calls `openPasskeyWallet({ credentialId })`; do not make a second passkey. If that fails as well, the app that keeps the passkey does not work for this: offer another kind of wallet.

Browsers hide the difference between "closed", "timed out" and "nothing found" on purpose. `cancelled`, `not_found` and `blocked` are the best reading of it, so word the screen softly.

`passkeySupport()` says `"yes"`, `"no"` or `"unknown"` before you ask, and `unlockMethod()` says what the device calls it (`"face-id"`, `"touch-id"`, `"windows-hello"`, `"screen-lock"`), or `"passkey"` when it cannot be told.

Both are also in `@mergenpay/passkey/support`, a small file without the Stellar SDK. Use that one for the first button of a page and load the rest when somebody presses it:

```ts
import { unlockMethod } from "@mergenpay/passkey/support";

const { createPasskeyWallet } = await import("@mergenpay/passkey"); // on the press
```

### What an app keeps

Two things are worth keeping in `localStorage`, and neither is a secret: `credentialId`, so that the next visit opens the right passkey without a list, and sealed texts. For a smart wallet the id also says which wallet it is, because its address follows from the id: somebody who copies the browser's files can work it out. Treat both as a convenience:

- Browsers clear this storage. Safari does it to a site that was not used in seven days of browsing, and a synced passkey arrives on a new device without it. So call `openPasskeyWallet()` without an id when there is none, and have a way to ask for what was sealed.
- A remembered passkey may be gone. After `not_found` or `cancelled` with an id, offer "use another passkey" (no id).

End a session as soon as its steps are done: `await wallet.session(0)`. `sessionMs` is only the latest moment at which it ends by itself.

## A smart wallet, for the other passkeys

A passkey that gives no secret can still sign, and a contract on Stellar can check that signature. So the same passkey gets a wallet after all: a contract (an address that starts with `C`) that obeys this passkey and nothing else. The person sees no difference. Your code does:

|                             | The wallet above                              | A smart wallet                                                       |
| --------------------------- | --------------------------------------------- | -------------------------------------------------------------------- |
| What it is                  | An account of Stellar itself                  | A contract that holds the money                                      |
| Which passkeys              | Those that give a secret                      | Nearly all                                                           |
| Who can pay it              | Every Stellar wallet                          | Mergen and other contracts, and wallets that can send to a contract  |
| Who sends and pays the fees | The wallet                                    | Somebody else. The wallet only approves                              |
| How often it asks           | Once, then nothing more during a session      | For every approval                                                   |
| What it costs to make       | Nothing. The account keeps a reserve of 1 XLM | About 0.06 XLM, from whoever sends it                                |
| What it costs to use        | The usual fee                                 | About 0.002 XLM for a payment by number                              |
| Who can open a sealed text  | Only the passkey                              | The app that keeps the passkey could as well. For notes, not secrets |

The costs were measured on the test network in December 2026.

**Use the first kind whenever the passkey allows it, and make a smart wallet only after `no_prf`.** Every wallet can pay an ordinary account, it needs nobody's help, and no contract stands between the person and the money.

```ts
import { PasskeyError, createPasskeyWallet } from "@mergenpay/passkey";

async function makeWallet(name: string) {
  try {
    // `orSmart` keeps a passkey that gives no secret. Without it, the useless passkey is removed.
    return await createPasskeyWallet({ name, orSmart: true });
  } catch (error) {
    if (!(error instanceof PasskeyError) || error.reason !== "no_prf") throw error;
    const { createSmartWallet } = await import("@mergenpay/passkey/smart");
    // The same passkey: nobody is asked again. `send` puts this one call on Stellar.
    return createSmartWallet({ name, passkey: error.passkey!, send });
  }
}
```

It needs one more package, `npm install smart-account-kit`. Load the file when it is needed, as above: with the part of the kit that it uses it is 11 KB (gzip).

Coming back takes one prompt and nothing stored, on every device that has the passkey:

```ts
import { asOwner } from "@mergenpay/passkey";
import { asContractOwner, openEitherWallet } from "@mergenpay/passkey/smart";

const wallet = await openEitherWallet();
// For @mergenpay/sdk. A smart wallet approves; `feePayer`, a key or a wallet of yours, sends and pays.
const owner = "sign" in wallet ? asOwner(wallet) : asContractOwner(wallet, feePayer);
```

One and the same passkey can give a secret on one device and none on another. So `openEitherWallet` looks for a smart wallet first, and opens the other kind when there is none. `no_prf` then means that the wallet is of the first kind and that this browser cannot open it. An app that remembers which kind it made calls `openPasskeyWallet` or `openSmartWallet` at once.

### What is audited, and what is not

- **The contracts** are [OpenZeppelin's](https://github.com/OpenZeppelin/stellar-contracts), version 0.8.0. They were [audited](https://www.openzeppelin.com/news/stellar-contracts-rc-v0.7.0-audit) as a release candidate of 0.7.0, so what runs here is newer than what was checked.
- **[smart-account-kit](https://github.com/stellar/smart-account-kit)** 0.11, which puts the approvals together, calls itself unaudited integration software.
- **This package** is not audited.

So a smart wallet made here is for test money or small amounts. On every network but the test network you have to name the contracts yourself (`parts`), so that nobody relies on them by accident. Code that this package has no way of signing for is refused before anything is made.

### How it finds the wallet, and what it checks

The address follows from the passkey's id by the kit's public rule, so there is nothing to store and no directory to ask. Before a wallet is handed over, the package reads the contract from Stellar and insists on the published code, on one single rule with this passkey as its only signer, and on this passkey's own key: the key it was made with, or a signature that it has just made. Anything else is `not_found`, when a wallet is made and when it is opened. `offline` means only that Stellar could not be asked.

Because the rule is public, somebody who sees the creation on its way could put a contract of their own at that address first. One that obeys anybody else is refused: other code, a second rule or signer, or another key beside this passkey's id. `createSmartWallet` then ends in `not_found`, and that passkey can never have a wallet, so make another one. What a contract did before it looked like this is not checked. Somebody who got there first with a key of their own could give themselves a right to the wallet's money, put this passkey's key in the place of theirs, and it would be taken for the wallet. The kit's own `connectWallet` checks how a wallet was created, so use that for real money, and send no money to a wallet before `createSmartWallet` has returned it.

## How it works

1. The browser asks the passkey one fixed question (the WebAuthn [`prf`](https://www.w3.org/TR/webauthn-3/#prf-extension) extension). The passkey answers with 32 secret bytes that only it can make, the same ones every time.
2. HKDF-SHA-256 turns the answer into two unrelated keys: the seed of the Stellar account, and a key for data that the app keeps on the device.
3. The seed signs and is overwritten. The next signature asks the passkey again.

The question and the two labels are frozen in [`src/derive.ts`](src/derive.ts) and pinned by a test: changing them would give everybody another, empty account.

### Why it asks twice when a wallet is made

Some apps make a passkey and then refuse to use it, and others give no secret at all. An account behind one of those could never be opened again. So the wallet is handed over only after the passkey has answered a second time, and nobody puts money in an account that is already lost. `onStep` tells you which prompt is next, so that the screen can say why.

## Choose the address of your site first

A passkey belongs to one web address, for good. If the site moves from `a.example` to `b.example`, every wallet made on the first is out of reach on the second, unless the first keeps running or lists the second as a [related origin](https://www.w3.org/TR/webauthn-3/#sctn-related-origins). Hosts such as `name.vercel.app` count as a whole: a passkey made there does not work on a domain you buy later.

## Where it works

Read on 2026-12-17 from [Corbado's table and measurements](https://www.corbado.com/blog/passkeys-prf-webauthn) (March to December 2026).

| Device                                   | Browser                                      | Logins that gave a secret |
| ---------------------------------------- | -------------------------------------------- | ------------------------- |
| iPhone and iPad, iOS 18 or newer         | Safari 18; Chrome and Firefox use its engine | 99% (iCloud Keychain)     |
| Mac, macOS 15 or newer                   | Safari 18, Chrome 132, Firefox 139           | 99% (iCloud Keychain)     |
| Android                                  | Chrome, Edge, Samsung Internet, Firefox 149  | 99% (Google)              |
| Windows 11 with the February 2026 update | Chrome and Edge 147, Firefox 148             | 87% (Windows Hello)       |
| Windows 10                               | Not with Windows Hello                       |                           |

It also depends on the app that keeps the passkey: 1Password 95%, Microsoft's password manager 38%, Bitwarden 12%, and Chrome's own profile on a Mac never. The package finds out by asking, so you only handle `no_prf`.

A smart wallet needs a passkey that signs with P-256 (ES256). Nearly all do. One that signs with RSA, as some Windows computers make, ends in `unsupported`.

## Security notes

- **What an attacker needs:** your page. A script that runs inside it can ask for the passkey like the app does, and during a session it would not even have to ask. Use a strict content security policy, load no scripts from others, and keep sessions short.
- **What is kept, and for how long:** the seed exists while one signature is made, or until a session ends (at most five minutes, and at once when the page is left). The key for local data stays while the wallet object is in use and cannot be read out of the browser. JavaScript cannot promise that no copy of a wiped secret is left in memory.
- **What is stored:** nothing, by this package. A sealed text is safe to store; it shows only how long the text is.
- **Synced passkeys:** iCloud, Google and others copy a passkey to the person's other devices. Whoever controls that account can open the wallet.
- **The name** you give is shown in the person's list of passkeys. Never put a phone number or an email there.
- **Adding a second key:** an account and a smart wallet can both have more than one signer, which is the way to a backup. This package does not do it for you.

## Develop

```sh
pnpm --filter @mergenpay/passkey test         # with a stand-in for the browser
pnpm --filter @mergenpay/passkey e2e          # real passkeys in Chromium's virtual device
pnpm --filter @mergenpay/passkey e2e:testnet  # makes, closes, reopens and uses both kinds on Stellar testnet
```

Chromium's virtual device lives in one page and is gone when that page closes, so the tests "close the page" by leaving it for `about:blank` and coming back: the memory is gone, the passkey is not. Real phones and computers have to be tried by hand.

## License

MIT
