# Add "pay a phone number" to your app

For developers of a wallet, a payment app or a contract on Stellar. Everything here runs on the **test network**, against the public deployment at https://mergen-pi.vercel.app, and every command on this page was run as it stands on 2026-12-14.

The sample number **+44 7700 900 100** is always linked, so you can pay it at any time. It is a made-up number from a range reserved for fiction, and it leads to a throwaway account: use test money only.

| You have                                           | What to do                                                          | Does Stellar check the link inside the payment? |
| -------------------------------------------------- | ------------------------------------------------------------------- | ----------------------------------------------- |
| A wallet that accepts addresses like `name*domain` | [Nothing. Try it](#1-a-wallet-that-accepts-namedomain)              | No                                              |
| An app in any language                             | [One HTTP request and one contract call](#2-any-language)           | Yes                                             |
| A TypeScript app                                   | [One function with the SDK](#3-typescript), and no number leaves it | Yes                                             |
| A Soroban contract                                 | [One call to the directory](#4-another-contract)                    | You decide                                      |

## 1. A wallet that accepts `name*domain`

Mergen answers the standard address lookup (SEP-0002), so a wallet that supports it can pay a number today. Set the wallet to the test network, and enter this as the recipient:

```text
+447700900100*mergen-pi.vercel.app
```

What the wallet asks behind it:

```sh
curl -s 'https://mergen-pi.vercel.app/address?q=%2B447700900100*mergen-pi.vercel.app&type=name'
```

```json
{
  "stellar_address": "+447700900100*mergen-pi.vercel.app",
  "account_id": "GDBH…X4BD",
  "memo_type": "text",
  "memo": "TESTNET"
}
```

The wallet then sends a plain payment, so Stellar does not check the link again. If the owner unlinks between your lookup and the payment, the money still goes out. The two ways below do not have that gap.

## 2. Any language

**Look the number up.** The answer names the identifier and the wallet behind it. The number travels in the body of the request, never in a URL.

```sh
curl -s https://mergen-pi.vercel.app/svc/attester/v1/lookup \
  -H 'content-type: application/json' -d '{"number":"+447700900100"}'
```

```json
{
  "status": "found",
  "record": {
    "identifier": "c50d6d5b11641d167c57a3626292628f5e37207e435ed033a44b56bc394aac2e",
    "owner": "GDBH427CX2A5LLE7WKBJZ6SEB2CY7OEF6NZPTHJW4TNX3X5CK2I5X4BD",
    "ownerSince": "2026-12-14T18:15:03.000Z",
    "expiresAt": "2027-03-14T18:14:58.000Z"
  }
}
```

`status` is `found`, `none`, `expired`, `conflict` or `invalid`.

**Show it to the person, then pay** with a call to `pay` on the pay contract. Here with the Stellar CLI and an account of your own called `payer`:

```sh
stellar keys generate payer --network testnet --fund

stellar contract invoke --network testnet --source-account payer \
  --id CC4ZT63HEH2WRK4R4W5OEB3DVGDKUQZTTABGFNSUXAOMLJKABHODLBZE -- pay \
  --from payer \
  --identifier c50d6d5b11641d167c57a3626292628f5e37207e435ed033a44b56bc394aac2e \
  --attesters '["GDNNW4FTXVVXTPFDT5JJTPXPCGMP6U6QGOSRQAO3XYCQTZASL6YW4Z25"]' \
  --max_age 0 \
  --token CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC \
  --amount 10000000 \
  --to GDBH427CX2A5LLE7WKBJZ6SEB2CY7OEF6NZPTHJW4TNX3X5CK2I5X4BD \
  --accept_new true \
  --note '"Lunch, thanks"'
```

| Argument     | What it is                                                                                                                                                |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `from`       | The account that pays. Only it signs                                                                                                                      |
| `identifier` | From the lookup. The number itself never reaches Stellar                                                                                                  |
| `attesters`  | Whose word you accept that a number belongs to a wallet: here, the number service of this deployment                                                      |
| `max_age`    | How old the attester's check may be, in seconds. 0 accepts any link that has not ended                                                                    |
| `token`      | The contract of the asset: XLM above, or USDC, `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`                                                 |
| `amount`     | In the smallest unit, 7 places down. 10000000 is 1                                                                                                        |
| `to`         | The wallet the person has just confirmed. If the number leads somewhere else by the time the payment runs, nothing moves                                  |
| `accept_new` | `true` only after you told the person that the number was linked less than 7 days ago (`ownerSince`). Otherwise `false`, and the contract refuses for you |
| `note`       | Up to 64 bytes, public, or `null`                                                                                                                         |

What a refusal means is in [the contract's list of errors](../contracts/README.md#error-codes-of-the-pay-contract). The ones a person can meet: 100 the number is not linked, 101 the link has ended, 122 it leads to another wallet now, 123 it is newly linked, 13 the recipient cannot receive this asset, and 10 the payer does not have enough.

## 3. TypeScript

With [`@mergen/sdk`](../packages/sdk/README.md) the number does not leave your app at all: the lookup sends a blinded point, and the record is read from the contract. The package is not on npm yet, so use it from a checkout of this repository.

```ts
import { readFile } from "node:fs/promises";
import { TESTNET, prepareCheckedPayment, resolvePhone, submitSigned } from "@mergen/sdk";

const SITE = "https://mergen-pi.vercel.app";
const deployment = JSON.parse(await readFile("contracts/testnet.json", "utf8"));
const directory = {
  rpcUrl: TESTNET.rpcUrl,
  contractId: deployment.directory,
  attester: deployment.attester,
};

/** Pays a phone number from `from`. `sign` is your wallet: it gets a transaction and signs it. */
export async function payPhoneNumber(number, { from, sign, confirm, amount, asset = "XLM", note }) {
  const found = await resolvePhone(number, {
    attesterUrl: `${SITE}/svc/attester`,
    pepperUrl: `${SITE}/svc/pepper`,
    directory,
  });
  if (found.status !== "found") return found.status; // "none", "expired", "unavailable", …

  // Newly linked: say so on your confirm screen.
  const isNew = Date.now() - Date.parse(found.record.ownerSince) < 7 * 86_400_000;
  if (!(await confirm({ number: found.e164, isNew }))) return "cancelled";

  const payment = await prepareCheckedPayment({
    rpcUrl: TESTNET.rpcUrl,
    payContractId: deployment.pay,
    attester: directory.attester,
    identifier: found.record.identifier,
    from,
    to: found.destination,
    assetId: deployment.assets.find((a) => a.code === asset).contractId,
    amount, // "1.5"
    note,
    acceptNewOwner: isNew,
  });
  const { hash } = await submitSigned(TESTNET.rpcUrl, await sign(payment));
  return hash;
}
```

`prepareCheckedPayment` throws a `DirectoryError` when the contract already refuses the payment, and `submitSigned` when it failed on its way. `reason` says which: see [the SDK's README](../packages/sdk/README.md#payments-that-stellar-checks).

## 4. Another contract

A contract can read the directory with a cross-contract call to `resolve(identifier, attesters, max_age)`, and gets the owner's address and the dates, or an error. [contracts/pay/src/lib.rs](../contracts/pay/src/lib.rs) is a complete example in about 60 lines: the two types to mirror, the client, and the rules worth copying.

- Pin the recipient the person confirmed, and compare it with the record inside your call.
- Ask for an explicit yes when `owner_since` is less than 7 days old.
- Let the caller choose the attesters. Do not trust every record.

## What your screens should say

- Before the payment: that the number is linked, and the caution when it is newly linked. Never show the address: nobody can check it, and the contract does.
- After a refusal: "Nothing was sent", and why. With the pay contract that is always true.
- Never put the number in a URL, a page title, a log or an analytics event.

## What is not there yet

- **Linking a real number.** This deployment links only the made-up demo numbers it hands out. Proving that a real number is yours is planned.
- **The main network.** Everything on this page is on the test network.
- **A secret lookup key here.** The key of this deployment is published, so the blinded lookup shows how it works and protects nothing yet. A deployment with a key of its own gives the SDK its public part as `lookupKey`.

Questions, or something that does not work in your wallet: open an [issue](https://github.com/mericcintosun/mergen/issues).
