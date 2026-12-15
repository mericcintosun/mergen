# @mergen/sdk

Turns a phone number into a Stellar address, and does the rest of what the Mergen app does: link and unlink a demo number, pay it, and watch for payments that arrive. Everything runs on Stellar testnet.

It is built on [`@mergen/core`](../core/README.md) and `@stellar/stellar-sdk`, runs in a browser and in Node, and holds no state. It is a workspace package and is not published to npm.

## Example

A lookup that keeps the number on this machine. It expects `pnpm dev` to be running.

```ts
import { TESTNET, resolvePhone } from "@mergen/sdk";

const attesterUrl = "http://localhost:8792";

// Where the records are: the directory contract, and the attester this number service signs as.
const health = await (await fetch(`${attesterUrl}/health`)).json();
const directory = {
  rpcUrl: TESTNET.rpcUrl,
  contractId: health.contractId,
  attester: health.attester,
};

const result = await resolvePhone("+44 7700 900 100", {
  attesterUrl,
  pepperUrl: "http://localhost:8793",
  directory,
});

if (result.status === "found") {
  result.destination; // the G… address to pay
  result.path; // "blind": only a blinded point left this process
  result.record.store; // "stellar": the record was read from the contract
}
```

The root README has a longer example that links a number, pays it and unlinks it: [SDK quick start](../../README.md#sdk-quick-start).

## Lookup

`resolvePhone(input, options)` normalises the input to E.164 and returns a `ResolveResult`. It never throws for a network or service error.

| Option           | Effect                                                                                                                                                                  |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `attesterUrl`    | The number service. Required.                                                                                                                                           |
| `pepperUrl`      | When set, the **blind path**: a blinded point goes to the blind lookup service, the answer is checked against the public key, and the record is read by identifier.     |
| `directory`      | With `pepperUrl`, the record is read from the directory contract through Soroban RPC, so no service is asked who owns the number. Without `pepperUrl` it has no effect. |
| `defaultCountry` | The country for a number typed without a calling code.                                                                                                                  |
| `fetch`          | A replacement for the global `fetch`, for tests.                                                                                                                        |

Without `pepperUrl` the lookup takes the **server path**: the number goes to the number service in a POST body. The blind path never falls back to the server path.

```ts
type ResolveResult =
  | {
      status: "found";
      path: "blind" | "server";
      e164: string;
      record: RecordView;
      destination: string;
    }
  | { status: "none" | "conflict" | "invalid"; path: "blind" | "server" }
  | { status: "expired"; path: "blind" | "server"; expiredAt: string }
  | { status: "rate_limited"; retryAfter: number }
  | { status: "unavailable" };
```

`toFederationAddress("+447700900100", "sandbox.localhost")` returns the SEP-0002 address `+447700900100*sandbox.localhost`.

## Link and unlink

| Function                                                           | What it does                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `claimDemoNumber({ attesterUrl, owner, directory?, pay? })`        | With `directory`: asks the number service for a demo number and a voucher, checks the voucher, sends `register` signed by the owner, and reads the record back from the contract. Tries up to 3 numbers if one is taken. With `pay` as well: the same approval opens the owner's line for dollars, through the pay contract's `link`. |
| `revokeDemoNumber({ attesterUrl, owner, identifier, directory? })` | With `directory`: sends `revoke` signed by the owner. No service takes part.                                                                                                                                                                                                                                                          |

`owner` is a `Keypair`, or a `WalletOwner` (`{ address, signTransaction }`) for a wallet that signs elsewhere. Both functions return a result object (`{ ok: true, … }` or `{ ok: false, error }`) and do not throw for a service or network error.

A dropped connection is not reported as a failure:

- Once a ledger has taken the link, the answer is `ok: true`, also when the record cannot be read back at that moment.
- `error: "timeout"` means that the transaction was sent and nobody could say how it ended. The answer carries the `hash`, and for a link the `number` and the `identifier` too. Look the identifier up with `readDirectory` before you ask for another number or send another unlink.
- With every other error, nothing was linked or unlinked. `bad_voucher` is a voucher that did not match what was asked for, `declined` is a wallet that did not sign, and `low_reserve` is an owner without the 0.5 XLM that the network holds back for the dollar line.
- A wallet that signs gets 4 minutes to approve a link, and a key in memory 90 seconds.

Without `directory`, both talk to the number service's local stand-in store with a signed request (`signMessage`, `verifyOwnerSignature`). That mode exists for a machine that could not reach testnet.

## The directory contract

| Function                                                                         | What it does                                                                                                                       |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `readDirectory(identifier, { rpcUrl, contractId, attester })`                    | Simulates `resolve` and returns `found`, `none`, `conflict`, `expired` or `unavailable`. It sends no transaction and needs no key. |
| `signRegisterVoucher({ attesterSecret, … })`                                     | The attester's side: signs the authorization entry for one exact `register` call.                                                  |
| `buildRegisterOperation(voucher, { contractId, attester, owner })`               | The owner's side: requires the signed call to equal, byte for byte, the one the owner expects, and returns the operation.          |
| `registerInDirectory({ rpcUrl, contractId, attester, voucher, signer })`         | Builds, signs and submits `register`. Returns `{ hash }`.                                                                          |
| `revokeInDirectory({ rpcUrl, contractId, attester, identifier, owner, signer })` | Builds, signs and submits `revoke`. Returns `{ hash }`.                                                                            |
| `submitSigned(rpcUrl, transaction)`                                              | Submits a signed contract transaction and waits until a ledger has taken it or none can any more. Returns `{ hash }`.              |

`latestLedger`, `registerArgs`, `registerInvocation`, `toRecordView` and `contractErrorCode` are the building blocks of the functions above.

Every function here and in the next section throws `DirectoryError`. Its `reason` is one of `bad_voucher`, `taken`, `not_found`, `expired`, `not_authorized`, `recipient_changed`, `new_owner`, `no_line`, `not_enough`, `low_reserve`, `fee_too_high`, `rejected`, `declined`, `failed`, `not_included`, `timeout` or `unavailable`. `code` is the contract's error code when there is one, and `hash` is the transaction once it has been sent. `failed` means that a ledger took the transaction and the call in it failed; `not_included` means that no ledger took it and none can any more; after `timeout` the outcome is not known. `fee_too_high` means that the RPC server asked for a fee of more than 1 XLM, which none of these calls costs; nothing was signed.

## Networks and keys

Everything is for the **test network** unless you say otherwise. `registerInDirectory`, `revokeInDirectory`, `linkInDirectory`, `prepareCheckedPayment` and `signRegisterVoucher` take a `networkPassphrase`, and so does a `directory` target: give `MAINNET.networkPassphrase` together with a main-network RPC server, and the transaction is signed for that network only.

`resolvePhone` checks every blind answer against the lookup service's public key. That is the published test key unless you pass `lookupKey`, the public part of the key a deployment uses (`lookupPublicKeyFromHex(hex, version)` in `@mergen/core`).

## Payments that Stellar checks

A payment through the pay contract moves the money only if the number still points to the recipient the payer confirmed, at the moment the payment runs. A payment that was signed before an unlink fails after it.

| Function                                                                                                                                     | What it does                                                                                                                                                                                                                                     |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `prepareCheckedPayment({ rpcUrl, payContractId, attester, identifier, from, to, assetId, amount, note?, acceptNewOwner, validForSeconds? })` | Builds a `pay` call and returns the transaction to sign. `assetId` is the contract of the asset, XLM or USDC. A `note` of up to 64 bytes travels inside the payment and is public. Throws at once when the contract already refuses the payment. |
| `submitSigned(rpcUrl, transaction)`                                                                                                          | The same function as above: submits it and follows it until the network has decided.                                                                                                                                                             |
| `linkInDirectory({ rpcUrl, contractId, attester, payContractId, assets, voucher, signer })`                                                  | Links a number and opens the owner's line for each issued asset, in one approval. If any part fails, nothing is kept.                                                                                                                            |
| `buildLinkOperation(voucher, expect, { payContractId, lines })`                                                                              | The operation behind it, with the one approval the owner gives.                                                                                                                                                                                  |
| `noteFits(note)`, `MAX_NOTE_BYTES`                                                                                                           | Whether a note fits. It is counted in bytes: "ğ" takes two.                                                                                                                                                                                      |

An asset is described as `{ code, contractId, issuer }`, with `issuer: null` for XLM. The two assets of the deployment are in [contracts/testnet.json](../../contracts/testnet.json), next to the contract addresses.

[scripts/chain-proof.mjs](../../scripts/chain-proof.mjs) is a complete program: it links a number, pays it in dollars with a note, unlinks it, and shows that a payment signed earlier fails.

## Plain payments, and what arrives

`buildPayment` and `submitPayment` make a plain XLM payment through Horizon. Nothing checks the number again inside one. The other functions serve both kinds.

| Function                                                                            | What it does                                                                                                                                                                                                                                                                                                                           |
| ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `buildPayment({ horizon, from, to, amountXlm, memoText? })`                         | Builds a native payment for testnet, valid for 180 seconds. `memoText` becomes the payment's public text memo.                                                                                                                                                                                                                         |
| `keySigner(keypair)`                                                                | Returns a function that signs a transaction with a key held in memory.                                                                                                                                                                                                                                                                 |
| `submitPayment(horizon, transaction)`                                               | Submits and returns `{ hash, ledger }`. Throws `PaymentError` with Horizon's result codes.                                                                                                                                                                                                                                             |
| `acceptWalletSignature(transaction, signedXdr, signer)`                             | Checks what a wallet sent back. `approved` only for the same transaction, on testnet, signed by `signer`; else `changed`, `other_network`, `other_account` or `unsigned`.                                                                                                                                                              |
| `checkPayerFunds({ horizon, account, amount, asset?, feeStroops? })`                | `ok`, `no_account` or `not_enough`: for `amount` of the asset (XLM when left out), and for the fee in XLM.                                                                                                                                                                                                                             |
| `watchPayments({ horizon, account, onPayment, onError?, assets?, payContractId? })` | Reports payments to `account` as they arrive, sent plainly or through a contract: XLM, and the issued assets in `assets`. Each comes with its note: the memo of a plain payment, or the note of one through `payContractId`. It listens to Horizon's stream and, where that is blocked, asks every 4 seconds. Returns a stop function. |
| `recentIncomingPayments({ horizon, account, limit?, assets?, payContractId? })`     | One read of the latest payments to `account`. `memo` is left out for a plain payment: ask `readPaymentMemo`.                                                                                                                                                                                                                           |
| `readPaymentMemo(horizon, hash)`                                                    | The text memo of one payment, or `null`.                                                                                                                                                                                                                                                                                               |
| `explorerUrl(base, "tx" \| "account", id)`                                          | A link to the explorer page.                                                                                                                                                                                                                                                                                                           |

## Testnet helpers

- `TESTNET`: the testnet passphrase and the public Horizon, Soroban RPC, Friendbot and explorer addresses.
- `MAINNET`: the same for the main network, without a faucet, and with two public Soroban RPC servers of other companies. Nothing uses it by default.
- `createGuestKeys({ horizonUrl, friendbotUrl, fundProxyUrl?, ownerStartXlm?, dollars?, onStep? })`: makes two random keys, asks Friendbot to fund the payer, and has the payer create the owner account with 5 XLM (or `ownerStartXlm`). With `dollars`, an issued test asset, the payer also buys some of it on testnet's own market in the same transaction; when nobody is selling, it goes without. It returns `{ owner, payer, fundingHash, dollars }` and stores nothing. It throws `FundingError`.
- `fundAccount({ address, horizonUrl, friendbotUrl, fundProxyUrl? })`: asks Friendbot for test XLM for an address that has none, and says whether the account is there afterwards.
- `isAccountId(address)`: true for a valid `G…` address.

The package also re-exports `toE164`, `tryToE164`, `formatGrouped`, `isDemoNumber`, `DEMO_RANGE` and `SAMPLE_NUMBER` from `@mergen/core`. The full list of exports is in [src/index.ts](src/index.ts).

## Test

```sh
pnpm --filter @mergen/sdk test       # 88 tests
pnpm --filter @mergen/sdk typecheck
pnpm --filter @mergen/sdk build      # writes dist/, which the app, the services and the scripts import
```

The tests use a fake network: they call nothing on Stellar. They cover both lookup paths, linking and unlinking in both modes, the directory client, payments and links through the pay contract, notes, incoming payments of every kind, and the checking of wallet signatures.
