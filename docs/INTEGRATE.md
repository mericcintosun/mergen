# Pay a phone number from your app

For developers of an app, a wallet, a contract or an assistant on Stellar. Your user types a phone number, sees who it is, and pays. The money goes straight from their wallet to the other person's, and Stellar checks inside the payment that the number still leads there.

Everything on this page is on the **test network**, with test money, against the public demo at https://mergen-pi.vercel.app. The number in the examples, **+44 7700 900 100**, is linked until 18 March 2027, so you can pay it at any time until then. It is made up, from a range that is reserved for fiction. People can link [a number that they really have](#real-phone-numbers) as well.

The packages are on npm under [@mergenpay](https://www.npmjs.com/org/mergenpay). To try a change of your own, clone this repository and start any example with `node examples/run.mjs quickstart`: it packs the packages of the checkout the way npm would and installs them into a copy of the example.

- [Try it in 10 seconds](#try-it-in-10-seconds)
- [Pick your path](#pick-your-path)
- [A payment in 60 seconds](#a-payment-in-60-seconds)
- [A web page, with any wallet](#a-web-page-with-any-wallet)
- [A wallet that takes name\*domain](#a-wallet-that-takes-namedomain)
- [Any other language](#any-other-language)
- [A contract](#a-contract)
- [An AI assistant](#an-ai-assistant)
- [Payments that repeat](#payments-that-repeat)
- [Real phone numbers](#real-phone-numbers)
- [Your own users' numbers](#your-own-users-numbers)
- [Pay numbers from a custody wallet, with Fystack](#pay-numbers-from-a-custody-wallet-with-fystack)
- [Spend it at a local QR code, with Gaian](#spend-it-at-a-local-qr-code-with-gaian)
- [What your screens should say](#what-your-screens-should-say)
- [When something goes wrong](#when-something-goes-wrong)
- [Who you trust, and what this cannot do](#who-you-trust-and-what-this-cannot-do)
- [Costs, limits and versions](#costs-limits-and-versions)

## Try it in 10 seconds

You need Node 22.12 or newer, and nothing else. `npx` asks once before it downloads the tool.

```sh
npx @mergenpay/cli find +447700900100
```

```text
Linked to a wallet.
  Pictures  🐢 🎈 🍀  turtle, balloon, clover
  Person    has had this number since 18 December 2026
  Wallet    GCJDXJQD6QJZWE2HU65BKW7GA45W35FZUQX27VZIH3AAJP63MD4H2DU6
            behind this number since 18 December 2026
  Ends      18 March 2027, unless its owner renews it

The person sees the same three pictures. They change if anybody else gets the number.
Nobody was told which number you looked up: only a blinded point left this machine.
```

Now pay it, from a new wallet with free test money. You are asked before anything is sent:

```sh
npx @mergenpay/cli pay +447700900100 1 --test-wallet
```

## Pick your path

| You are building                                                             | What you add                                                | Does Stellar check the number inside the payment? |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------- |
| [A JavaScript or TypeScript app](#a-payment-in-60-seconds)                   | One function call                                           | Yes                                               |
| [A web page that works with any wallet](#a-web-page-with-any-wallet)         | The same call, with the wallet's own `signTransaction`      | Yes                                               |
| [A wallet that takes `name*domain` already](#a-wallet-that-takes-namedomain) | Nothing                                                     | No                                                |
| [An app in any other language](#any-other-language)                          | One HTTP request and one contract call                      | Yes                                               |
| [A contract](#a-contract)                                                    | One Rust crate and one call                                 | You decide                                        |
| [An AI assistant](#an-ai-assistant)                                          | One entry in its settings                                   | Yes, and a spending limit too                     |
| [An app where people link their own number](#real-phone-numbers)             | A login with Telegram, and a proof made on their device     | Yes                                               |
| [An app that knows its users' numbers](#your-own-users-numbers)              | A key of your own, to link those numbers for others to find | Yes                                               |

Every program on this page is a copy of a file that runs, in [examples](../examples) or in [contracts/examples](../contracts/examples). For every pull request and every push to `main`, CI compares the two and installs the examples from the packed packages, all but [real-number](../examples/real-number), which only runs in this repository, and [python](../examples/python), which has no package of ours.

## A payment in 60 seconds

```sh
mkdir pay-a-number && cd pay-a-number
npm install @mergenpay/sdk @stellar/stellar-sdk
```

npm may warn about axios. Stellar's own SDK asks for an older version of it, and this in your `package.json`, before you install, brings the corrected one: `"overrides": { "axios": "^1.22.0" }`.

Save this as `pay.mjs`:

<!-- from: examples/quickstart/pay.mjs -->

```js
import {
  TESTNET,
  createGuestKeys,
  payPhoneNumber,
  picturesInWords,
  signWithKey,
} from "@mergenpay/sdk";

// A new wallet with free test money. In your app, this is the wallet of the person who pays.
const { payer } = await createGuestKeys(TESTNET);

const result = await payPhoneNumber({
  number: "+447700900100",
  dollars: "1",
  asset: "XLM",
  note: "Hello",
  from: payer.publicKey(),
  signTransaction: signWithKey(payer),
  confirm: ({ amount, asset, record }) => {
    console.log(`${amount} ${asset} to ${picturesInWords(record.mark)}`);
    return true; // ask the person here
  },
});
console.log(result.status, result.status === "not_paid" ? result.message : result.explorerUrl);
```

```sh
node pay.mjs
```

```text
8.5064578 XLM to turtle, balloon, clover
paid https://stellar.expert/explorer/testnet/tx/693ed22900fd011952706bc18647831c9189b2c5ec0c996f7572bbf6900906a0
```

What happened:

1. The number was looked up without telling the lookup service which one it was.
2. One dollar became 8.51 XLM, with a price from a feed on Stellar.
3. `confirm` got the person behind the number, as three pictures. [The screens](#what-your-screens-should-say) say more about them.
4. The pay contract looked the number up again and checked the price, and moved the money in the same step. If the number had gone to another wallet in between, nothing would have moved.

`payPhoneNumber` does not throw when a payment goes wrong. `status` is `paid`, `not_paid` with a `reason`, or `unknown`: the payment was sent and nobody could say yet how it ended.

| Option                     | What it does                                                                                                                                           |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `amount: "5"`              | 5 test dollars (USDC), or 5 XLM with `asset: "XLM"`                                                                                                    |
| `dollars: "5"`             | The value in dollars instead, whatever the asset. If the price has moved by more than 1% when the payment runs, nothing is sent (`maxOffPercent`)      |
| `note`                     | Up to 64 bytes. Everybody can read it                                                                                                                  |
| `known`                    | `{ mark, owner }` of this person from the last payment. See [Recognise a person again](#recognise-a-person-again)                                      |
| `confirm`                  | Your question to the payer. Return `false` and nothing is sent. Without it, a number that came to its wallet less than 7 days ago is refused, not paid |
| `number`, `defaultCountry` | Any way a person writes a number. Without a calling code, name the country: `"GB"`                                                                     |

To build, sign and send in steps of your own, use `resolvePhone`, `prepareCheckedPayment` and `submitSigned`: see [the SDK](../packages/sdk/README.md).

**Does a payment of yours wait for a second signature?** It can wait for days, with `validForSeconds` in `prepareCheckedPayment`, and Stellar still looks the number up when the money moves. [examples/two-approvals](../examples/two-approvals) does that with an account that needs two signatures, and lists what can spoil a payment while it waits.

## A web page, with any wallet

`payPhoneNumber` takes the `signTransaction` that Stellar wallets have in common (SEP-43). With [Stellar Wallets Kit](https://stellarwalletskit.dev/), which talks to most of them:

<!-- from: examples/web-vanilla/main.js -->

```js
const { address } = await StellarWalletsKit.authModal();
say("Looking the number up…");
const result = await payPhoneNumber({
  number,
  amount,
  from: address,
  signTransaction: (xdr, options) => StellarWalletsKit.signTransaction(xdr, options),
  known: known.get(number),
  confirm,
});
```

Only text goes to the wallet and back, so it does not matter which version of the Stellar SDK the wallet uses. From the answer the SDK takes the signature and nothing else, and only if it is good for exactly the payment that was built.

The whole page, with the dialog that shows who is being paid, is [examples/web-vanilla](../examples/web-vanilla). To run it you need a wallet in your browser that is set to the test network:

```sh
git clone https://github.com/mericcintosun/mergen
cd mergen/examples/web-vanilla
npm install
npm start
```

The two services answer requests from any origin, so a page needs no server of its own.

### Recognise a person again

A number can move to another wallet of the same person, and it can go to another person. Both look the same in an address. So Stellar draws a random **mark** for a person when they first get a number. It stays when they move the number, and it is another one for anybody else.

Keep `{ mark, owner }` with the contact after a payment, and hand it over as `known` the next time. Neither is secret. `confirm` then gets one of these as `person`:

| `person`       | What it means                                           | What to do                            |
| -------------- | ------------------------------------------------------- | ------------------------------------- |
| `first_time`   | There is nothing to compare with                        | Show the three pictures               |
| `same`         | The same person, in the same wallet                     | Nothing special                       |
| `moved`        | The same person, who moved the number to another wallet | Mention it                            |
| `someone_else` | Somebody else has the number now                        | Warn, and do not offer to pay at once |

[examples/node-payout](../examples/node-payout) does this for a list of people: it keeps phone numbers and no addresses, and a line is not paid when the number belongs to somebody else than last time.

## A wallet that takes name\*domain

There is nothing to build. Mergen answers Stellar's standard address lookup (SEP-0002), so a wallet that supports it can pay a number today. Set the wallet to the test network and enter this as the recipient:

```text
+447700900100*mergen-pi.vercel.app
```

By their own code, which we read on 24 December 2026, these take such an address when somebody sends, also on the test network: [Varial](https://github.com/stellar/freighter/blob/bad38ffc05714e10d5ea2298c2cec180337e25f2/extension/src/helpers/stellar.ts#L361-L376) (formerly Freighter), [StellarTerm](https://github.com/stellarterm/stellarterm/blob/9b9f840a61345db4ff0cc6a099b439fc301b0704/src/lib/helpers/Validate.js#L94) and Stellar's [Account Viewer](https://github.com/stellar/account-viewer-v2/blob/a8941157f5128723bd3482a2d90ac885c041d3bb/src/components/SendTransaction/CreateTransaction.tsx#L175-L179). Not every wallet does. [Albedo](https://github.com/stellar-expert/albedo/blob/0abb1b84ac127a06426cad972f080d0e1c96f0f9/frontend/src/ui/wallet/transfer/transfer-destination-view.js#L27) takes no domain with a hyphen in it, so it refuses this one, and [xBull](https://github.com/Creit-Tech/xBull-Wallet/blob/8308875557be12f25aac9b984152c822d2ff1989/src/app/shared/forms-validators/valid-recipient.validator.ts#L8-L26) takes no such address at all.

What the wallet asks behind it:

```sh
curl -s 'https://mergen-pi.vercel.app/address?q=%2B447700900100*mergen-pi.vercel.app&type=name'
```

```json
{
  "stellar_address": "+447700900100*mergen-pi.vercel.app",
  "account_id": "GCJDXJQD6QJZWE2HU65BKW7GA45W35FZUQX27VZIH3AAJP63MD4H2DU6",
  "memo_type": "text",
  "memo": "TESTNET"
}
```

A number can also lead to a smart wallet, which is a contract (`C…`). The standard has no form for one, so the answer is the same 404 as for a number that nobody has linked. Every other way on this page can pay it, except [from a custody wallet](#pay-numbers-from-a-custody-wallet-with-fystack).

This way has a gap, which only [a payment from a custody wallet](#pay-numbers-from-a-custody-wallet-with-fystack) has as well. The wallet sends a plain payment, so Stellar does not look the number up again: if the owner unlinks it between the lookup and the payment, the money still goes to the old wallet. The number also travels in the address of a request, because the standard says so.

## Any other language

**1. Look the number up.** It goes in the body of the request, never in the address.

```sh
curl -s https://mergen-pi.vercel.app/svc/attester/v1/lookup \
  -H 'content-type: application/json' -d '{"number":"+447700900100"}'
```

```json
{
  "status": "found",
  "record": {
    "identifier": "53ba6e922697463d673a88fd411a5976e099829c0b09b21a07e0926c6765684a",
    "owner": "GCJDXJQD6QJZWE2HU65BKW7GA45W35FZUQX27VZIH3AAJP63MD4H2DU6",
    "ownerSince": "2026-12-18T23:21:10.000Z",
    "expiresAt": "2027-03-18T23:21:05.000Z",
    "mark": 195734544,
    "markSince": "2026-12-18T23:21:10.000Z"
  }
}
```

`status` is `found`, `none`, `expired` or `conflict`; a number that cannot exist gets a 400. `owner` is an account (`G…`) or a contract (`C…`), and the call below pays both. The answer has a few more fields. One is `attester`: [who vouches for the link](#which-attester-counts). You can ignore the others.

**2. Show who it is, and ask.** The three pictures are `mark & 127`, `(mark >> 7) & 127` and `(mark >> 14) & 127` in [this list](../packages/core/pictures.json).

**3. Pay** with a call to `pay` on the pay contract. With the Stellar CLI and a test account:

```sh
stellar keys generate payer --network testnet --fund

stellar contract invoke --network testnet --source-account payer \
  --id CC5SE2YCUM22JPMCK6Q26RYWRGCDRXTWGZOUEE2GOIIQFYDYCPMG6SJA -- pay \
  --from payer \
  --identifier 53ba6e922697463d673a88fd411a5976e099829c0b09b21a07e0926c6765684a \
  --attesters '["GDNNW4FTXVVXTPFDT5JJTPXPCGMP6U6QGOSRQAO3XYCQTZASL6YW4Z25"]' \
  --max_age 0 \
  --token CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC \
  --amount 10000000 \
  --to GCJDXJQD6QJZWE2HU65BKW7GA45W35FZUQX27VZIH3AAJP63MD4H2DU6 \
  --accept_new true \
  --note '"Lunch, thanks"'
```

[examples/python/pay.py](../examples/python/pay.py) is the same in about 50 lines of Python, with the `stellar-sdk` package and nothing of ours.

<details>
<summary>What each argument means</summary>

| Argument     | What it is                                                                                                                                                                                                                          |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `from`       | The account that pays. Only it signs                                                                                                                                                                                                |
| `identifier` | From the lookup. It does not show the number                                                                                                                                                                                        |
| `attesters`  | Whose word you accept that a number belongs to a wallet. Above it is the demo's number service, for a made-up number. A real one has [another](#which-attester-counts). Decide it by the number, and do not take it from the answer |
| `max_age`    | How old its check may be, in seconds. 0 takes any link that has not ended                                                                                                                                                           |
| `token`      | The contract of the asset: XLM above, or USDC, `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`                                                                                                                           |
| `amount`     | In the smallest unit, 7 places down: 10000000 is 1                                                                                                                                                                                  |
| `to`         | The wallet the payer was shown. If the number leads somewhere else when the payment runs, nothing moves                                                                                                                             |
| `accept_new` | `true` only after you told the payer that the number came to this wallet less than 7 days ago (`ownerSince`). With `false` the contract refuses such a payment                                                                      |
| `note`       | Up to 64 bytes, public, or nothing                                                                                                                                                                                                  |
| `worth`      | Nothing, or what the payer was told the payment is worth: `{"dollars":"50000000","max_off_bps":100}` is 5 dollars, give or take 1%. The contract checks it with a price feed                                                        |

</details>

In this lookup the number service sees the number, and you believe it that the identifier belongs to that number. It keeps nothing, but your users may not want that. The other way, which the SDK takes, sends only a blinded point and works the identifier out on the device: [how an identifier is derived](../packages/core/README.md#how-an-identifier-is-derived) has the five steps, for any language with a BLS12-381 library.

## A contract

A contract can ask the directory which wallet a number leads to. Our interface crate has the types and the client:

```toml
[dependencies]
soroban-sdk = "30.0.0"
mergen-interface = { git = "https://github.com/mericcintosun/mergen" }
```

This one gives something once for each phone number, and never sees a number:

<!-- from: contracts/examples/one-per-number/src/lib.rs -->

```rust
who.require_auth();
let terms = Self::terms(env.clone());
let directory = DirectoryClient::new(&env, &terms.directory);
let found = directory.resolve(&identifier, &vec![&env, terms.attester], &0);
// A number in a shared account (an exchange's) is the exchange's to sign for.
if found.record.owner != who || found.record.muxed_id.is_some() {
    return Err(Error::NotYours);
}
```

[The contract](../contracts/examples/one-per-number/src/lib.rs) is on the test network, and [examples/contract-claim](../examples/contract-claim) claims a gift from it and is refused the second one. When the directory has no answer, the call fails with the directory's own code, for example 100: the number is not linked.

Five rules worth copying:

- **Fix the attester, or let the payer name it.** Never take it from the person who gains something: anybody can vouch for themselves. Real and made-up numbers have [different ones](#which-attester-counts).
- **To count numbers, take an attester with a key,** as this contract does. The one for real numbers does not say that a number has [only one identifier](#what-it-does-not-do).
- **Pin the recipient the payer saw,** and compare it with the record inside your call.
- **To pay the same person later, keep the `mark`,** and refuse when it differs. The wallet may change; the person may not.
- **Mind shared accounts.** A record with a `muxed_id` is one customer inside an exchange's account. Pay both parts, or refuse.

Every function, event and error code is in [contracts/README.md](../contracts/README.md).

## An AI assistant

[`@mergenpay/mcp`](../packages/mcp/README.md) lets an assistant pay the people you name, up to a limit. You sign the limit once. From then on it is a rule on Stellar, not a sentence in a prompt: it holds whatever the assistant is told, and the money stays in your wallet until it is paid.

Make the assistant's key and its budget, at most 20 test dollars in any 7 days:

```sh
npx @mergenpay/mcp setup --person "Sample=+447700900100" --limit 20 --period 7
```

Then add the server to the assistant's settings:

<!-- from: examples/mcp/mcp.json -->

```json
{
  "mcpServers": {
    "mergen": {
      "command": "npx",
      "args": ["-y", "@mergenpay/mcp"]
    }
  }
}
```

In Claude Code, this does the same:

```sh
claude mcp add mergen -- npx -y @mergenpay/mcp
```

Ask it "Who can you pay?", then "Pay Sample 1.50 for coffee." To take the budget away: `npx @mergenpay/mcp stop`. A budget is for real phone numbers or for made-up ones, because it goes by one attester. [A real number](#real-phone-numbers) needs version 0.3.0 or newer.

To give a budget to a program of your own, use `allowAssistant` and `spendAsAssistant` from [the SDK](../packages/sdk/README.md#later-and-again).

## Payments that repeat

A standing order names a person, not an address. The payer signs once:

<!-- from: examples/standing-order/order.mjs -->

```js
// 5 XLM now, and again every week: four times in all.
const { id } = await createOrder({
  from: payer.publicKey(),
  signer: payer,
  identifier: record.identifier,
  mark: record.mark, // this person, whichever wallet they move the number to
  attester: record.attester, // whoever says that the number is theirs
  assetId: xlm.contractId,
  amount: "5",
  everySeconds: 7 * 86_400,
  times: 4,
  firstAt: 0, // 0 means now
  note: "Piano lesson",
});
```

The money stays in the payer's wallet. When a payment is due, anybody can trigger it (`runOrder`, or `askToRunOrder` to have the number service do it), and it can go to nobody else. Nothing on Stellar starts by itself, so somebody has to look every day. In the public demo [a job of ours](ARCHITECTURE.md#a-standing-order) does that, for every order. With contracts of your own, you need a job of your own. If somebody else gets the number, the order pays nobody. The last payment has to be within 160 days. The whole program is [examples/standing-order](../examples/standing-order).

**The number has to be linked on that day.** The link of a real number ends after 30 days and that of a made-up one after a week, unless its owner renews it. Then `runOrder` throws `expired`, and `askToRunOrder` says `false`. The payment then waits until the next one is due, and it goes out once the same wallet has linked the number again. After that it is skipped, and the money stays with the payer. So an app that shows an order should look the number up as well, and say when its link ends before the next payment.

## Real phone numbers

People can link the number that they really have, and nobody has to take our word for it. They log in with [Telegram](https://core.telegram.org/bots/telegram-login), and Telegram signs an answer that names their number. Their own device makes a zero-knowledge proof about that answer, and a contract on Stellar checks the signature and the proof. Nobody has a key to that contract. No server of ours gets the number for this, and no key of ours can link a real number or change one. What is left to trust is Telegram, and our page while somebody links. [How it works](ARCHITECTURE.md#proving-a-real-number) has every step.

**This needs version 0.3.0 of the packages or newer.** An older one does not find a number that was linked this way, and it still goes by our word for real numbers.

Paying one needs nothing new: `payPhoneNumber` and `resolvePhone` go by the number. `record.attester` then says who vouches for it. Hand that on as `attester` when you do more with the number: `prepareCheckedPayment`, `createOrder`, `allowAssistant`, `moveNumber` and `revokeNumber` take it.

### Which attester counts

A contract, and a call that you put together yourself, has to name whose word it accepts. A number has two identifiers, and its record stands under the one that belongs to its attester:

| The number                            | Its attester                                                                                                   | Its identifier                        |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| Made up: +44 7700 900 000 to 999      | The demo's number service, which has a key: `GDNNW4FTXVVXTPFDT5JJTPXPCGMP6U6QGOSRQAO3XYCQTZASL6YW4Z25`         | Version 1                             |
| Real: any other                       | The contract that checks what Telegram has signed: `CANRMO3V424M4JO2TXWJSSIQFP7F2DE6IABME7B6S7HM4LJ4SC3KP73Z`  | Version 2, which has the number in it |
| For practice: +1 212 555 0100 to 0199 | Do not name it: `CD7MIKHBJF2KURSWNCKZ7A7Z4VNWY5IKUCTJAQWC2VVWN6RK5WKWMJHT` goes by a pretend login (see below) | Version 2                             |

- **Take the identifier that fits.** `resolvePhone` gives it as `record.identifier`, and [the core package](../packages/core/README.md#how-an-identifier-is-derived) says how both are made.
- **If your contract takes both kinds,** put both attesters into the list that you give to `resolve` or `pay`. A call asks for one identifier, and only one of the two has a record under it. But a contract cannot see which kind of identifier it was given. So with both in the list you also accept our word, because a key can vouch for any identifier.
- **To accept only what Telegram has signed,** name the contract and nobody else. In the SDK that is a `deployment` with `attester: TESTNET_DEPLOYMENT.telegram.contractId`. Made-up numbers are not found then.
- **Never put the practice contract into a list of attesters.** On our site people can try all this with [a practice login](ARCHITECTURE.md#the-practice-login) and one of the numbers +1 212 555 0100 to 0199. The contract behind it, `CD7MIKHBJF2KURSWNCKZ7A7Z4VNWY5IKUCTJAQWC2VVWN6RK5WKWMJHT`, believes a key that everybody knows, so everybody can have it vouch for any number. Your contract does not see which number an identifier stands for, so it could not tell. The packages take its word for those hundred numbers only, and only in [an app that names it](../packages/sdk/README.md#the-practice-login).

### Let people link theirs in your app

<!-- from: examples/real-number/link.mjs -->

```js
// 1. The word for the login. It is made here, for this wallet alone, and nobody is asked for it.
const { clientId, nonce, salt } = startNumberProof({ deployment, owner: owner.publicKey() });

// 2. The person logs in. Telegram signs an answer with their number and that word in it.
const idToken = await logIn({ clientId, nonce });

// 3. Their device makes the proof, which takes some seconds, and their wallet links the number.
const linked = await claimProvenNumber({
  deployment,
  owner,
  salt,
  idToken,
  makeProof: proveInNode, // in a page: browserProver().prove
  onNumber: (number) => console.log(`Making the proof that ${number} is theirs…`),
});
```

[The whole program](../examples/real-number) runs with a pretend login, so you can try it without a phone. Your app brings three things:

- **The login window.** Open `https://oauth.telegram.org/auth` with `client_id`, `nonce`, `response_type=post_message`, `scope=openid phone` and your page as `redirect_uri`. It gives your page the signed answer with `postMessage`. [Our site](../apps/web/src/features/onboarding/telegram.ts) does this without any script of Telegram's. Open the window straight from the press, or the browser blocks it: `startNumberProof` asks nobody, so there is nothing to wait for.
- **The program that makes the proof,** [packages/telegram-proof](../packages/telegram-proof). It is in this repository and not on npm yet. `browserProver()` fetches about 23 MB once, which `prepare()` can do while the person logs in. On one new laptop, with an M4, a proof then took 5 to 6 seconds in Chromium, 6 to 7 in WebKit and 2 to 2.5 in Node with four threads, with about 310 MB of memory in the browser. No phone has been measured. Telegram's signed answer may have up to 1,792 letters; a longer one is refused before anything is started. A site that is built with Vite needs the plugin that comes with it. Never make the proof on a server: that server would see the number.
- **A bot and a contract of your own.** Telegram opens this login only on the pages that its bot knows, and a contract takes the answers for one bot. The demo's are for our page. So you make a bot and create [the contract](../contracts/telegram-attester/src/lib.rs) for it ([the steps](ARCHITECTURE.md#a-site-of-your-own)), and put both into your `deployment`: `telegram: { contractId, app, insteadOf: attester }`. Whoever pays those numbers has to name that contract too. The short way is to send people to https://mergen-pi.vercel.app: what they link there is found by every app that goes by the demo.

`claimProvenNumber` answers `{ ok: true, … }` or `{ ok: false, error }`:

| `error`       | What happened                                                                                     | What helps the person                           |
| ------------- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| `not_proven`  | The answer names no number, is for another wallet or older than 15 minutes, or Stellar refused it | Log in again                                    |
| `not_a_phone` | The number works in Telegram only (+888…), so nobody could pay it                                 | An account there with a phone number            |
| `no_proof`    | This device could not make the proof                                                              | Another device, or a browser that is up to date |
| `taken`       | The number leads to another wallet                                                                | Unlink it or move it there, or wait for its end |
| `unavailable` | A service or the network could not be asked, or your `deployment` names no such contract          | Try again in a moment                           |

`no_proof` also comes when Telegram's answer is longer than 1,792 letters, because of a very long name. Another device does not help then, and a shorter name in Telegram does. And it comes when the connection drops while `browserProver()` still fetches its files. The error that `makeProof` ends with says which it was: it begins with “Telegram's answer is too long” or with “The prover did not arrive”.

It can also end like any other link: `declined`, `low_reserve` (the 0.5 XLM for the dollar line is missing), `rate_limited` with `retryAfter`, and `timeout` with a `hash`. After `timeout` the number may be linked already, so look it up before you try again.

### What it does not do

- **It still rests on Telegram.** Telegram says who has which number: we took our own word out, and not theirs. It can also find out which wallet its user linked, because it knows the answer that it signed.
- **It does not help against a dishonest page.** While somebody links their number, the page could ask Telegram for an answer for a wallet of its own.
- **It is not for "one gift for each number".** The proof does not show that a number has only one identifier. With a wrong secret, a person gets another one for their own number. Nobody ever looks for that one, so no payment goes wrong. But a contract that gives something once for each number must not take this contract's word: the same person could come again and again. [Ours](#a-contract) stays with an attester that has a key.
- **It does not last.** Numbers change hands, so a link ends after 30 days and the person logs in again, before the end or after it. In the same wallet they stay the same person, with the same pictures. Until it ends, only that wallet can unlink the number or move it, and somebody who has lost the wallet has to wait.
- **It does not outlive Telegram's key.** When Telegram signs with a new one, a new contract is needed, and people link their numbers again.
- **It is a trial, and not for real money.** Nobody from outside has checked our contract, the circuit, which says what a proof has to show, or the parts of the proof checker that our proofs go through: OpenZeppelin's audit of that checker covers an earlier version. The curve under the proofs has been called insecure. So somebody who breaks one of these parts may get a false proof past the contract and link a number that is not theirs. [What is known, and what it takes](../SECURITY.md#known-and-not-solved-yet). Real numbers are on the test network only, for trying out.

## Your own users' numbers

You have checked your users' phone numbers already? Then you can link them in the same directory, with a key of your own. Nobody has to allow it.

<!-- from: examples/own-numbers/vouch.mjs -->

```js
// The same contracts as everybody, with your word in the place of ours.
const deployment = { ...TESTNET_DEPLOYMENT, attester: attester.publicKey() };
```

<!-- from: examples/own-numbers/vouch.mjs -->

```js
// 1. Your server vouches: this number, this wallet, for 30 days.
const voucher = await vouchForNumber({
  attester,
  number,
  owner: owner.publicKey(),
  days: 30,
  deployment,
});

// 2. The user's wallet links the number. Only it can, and only with your voucher.
const linked = await linkNumber({ number, voucher, owner, deployment });
```

Records of different keys are kept apart, and whoever pays chooses whose word counts. An app that hands this `deployment` to `payPhoneNumber` finds your users; every other app goes on as before. It then goes by your word for every number, so it does not find the ones that people have linked [with Telegram](#real-phone-numbers). [examples/own-numbers](../examples/own-numbers) does all of it, with a payment at the end.

Without numbers of your own, `claimDemoNumber({ owner })` links a made-up one to any wallet of the test network, for trying things out. `moveNumber` takes a number to another wallet with both wallets' approval, and `revokeNumber` unlinks it with the owner's signature alone.

The wallet may be a smart wallet too. Vouch for its address (`C…`), and link with `asContractOwner(wallet, feePayer)` from [`@mergenpay/passkey/smart`](../packages/passkey/README.md#a-smart-wallet-for-the-other-passkeys) as the owner: it approves, and your `feePayer` sends.

To run everything yourself, with your own contracts, services and lookup key, see [services/hosted](../services/hosted/README.md) and [contracts](../contracts/README.md). Then hand your own `deployment` to every call.

## Pay numbers from a custody wallet, with Fystack

A business that keeps its money with a custody service often cannot sign a Mergen payment, because the service signs only withdrawals of its own. On Stellar, [Fystack](https://fystack.io) is such a service, with MPC wallets whose key is split between several parties. It added Stellar in its version 0.5.0, and its sandbox pays on Stellar's test network. [examples/fystack-payout](../examples/fystack-payout) pays a list of phone numbers from such a wallet: Mergen finds the wallet behind each number, and Fystack sends an ordinary Stellar payment to it. [A payment of the example](https://stellar.expert/explorer/testnet/tx/49152c6ed7d349309d31e244c368e7b99a5d1fac79abfde413500d95b6375907) is on Stellar's test network.

That payment does not go through the pay contract, so Stellar does not check the number again inside it. The program looks each number up twice instead, when it reads the list and right before it asks Fystack for the money, and pays only when both found the same person in the same wallet:

<!-- from: examples/fystack-payout/decide.mjs -->

```js
const known = { mark: first.record.mark, owner: first.destination };
const person = checkPerson({ mark: second.record.mark, owner: second.destination }, known);
```

<!-- from: examples/fystack-payout/payout.mjs -->

```js
// One key for this one withdrawal: asking again with it never pays twice.
withdrawal = await fystack.requestWithdrawal(
  entry.wallet ?? walletId,
  { assetId, amount: entry.amount, recipientAddress: entry.destination },
  entry.key,
);
```

A withdrawal can wait hours for somebody's approval, and a number can change hands in that time. So the program reads the number again every half minute while it waits, and says not to approve the payment once the number leads somewhere else. A gap is left: a number that moves after the last look is paid at the old address. Use this path where the money has to stay in custody, and Mergen's own payment everywhere else.

- Every request to Fystack is signed with the API secret, so it comes from your server, never from a browser. The example signs with `node:crypto` and no package of Fystack's: its SDK 0.2.0 has no Stellar address type.
- It pays XLM to accounts (`G…`). A smart wallet (`C…`) is skipped, because a classic payment cannot reach it.
- `npm run setup` makes the MPC wallet, finds its Stellar address and fills it with free test XLM from Friendbot.
- Keep what you asked for. The example gives every line of its list a reference and writes it down before it asks Fystack, so a second run follows the open payment and never pays twice.
- Make the `X-Idempotency-Key` from that reference, and do not draw it at random. When an answer is lost, the next run asks with the same key, and Fystack gives back the withdrawal it has. It does that for 24 hours. It keeps a refusal in the same way, so after a refusal ask with a new key: the example counts the final answers and puts that count into the key.

## Spend it at a local QR code, with Gaian

Dollars that came by phone number can pay a shop. [Gaian](https://developer.gaian.network) takes dollars on Stellar and pays a local payment QR code, such as PIX in Brazil or VietQR in Vietnam, in the shop's own money. [examples/gaian-qr](../examples/gaian-qr) has both halves for the test network: a payment to a made-up number, and then a PIX code paid with that money in Gaian's sandbox. It needs a sandbox key of Gaian's in `.env`. It ran from start to end on 23 December 2026: [the payment to Gaian](https://stellar.expert/explorer/testnet/tx/77cab984363b3534a7506dc375cd5e9b5053af15b2c125b3cdbb8c010585e7f5).

Gaian's order comes with an unsigned Stellar transaction, and the paid wallet's key signs it. So the example reads it first:

<!-- from: examples/gaian-qr/spend.mjs -->

```js
const checked = checkDeposit(order.encodedTransaction, {
  payer: owner.publicKey(),
  depositAddress: order.depositAddress,
  amount: order.settlementAmount,
  memo: order.memo,
  expiresAt: order.expiresAt,
});
```

It signs only exactly one payment of Circle's test dollar, of the order's amount, from that wallet to Gaian's deposit address, with the order's memo, that cannot land after the order expires and has no other condition. The last part matters for every transaction that somebody else builds and your key signs: with a minimum sequence number in it, one small payment can use up all the numbers that the account has left, and the account never sends anything again.

What is real in it, and what is not:

- **Real:** the payment to Gaian's deposit address on the test network, and Gaian's sandbox order and its check of that payment on Stellar.
- **Simulated by the sandbox:** the payout to the owner of the QR code, and the KYC, which takes made-up details.
- **Not through Mergen's pay contract.** That half is an ordinary Stellar payment to Gaian's address. Mergen checks the number on the way in; Gaian matches the payment to its order by the memo.
- Every request to Gaian is signed with your key ([gaian.mjs](../examples/gaian-qr/gaian.mjs), with `node:crypto` and `fetch`). Keep the `=` at the end of the signature: Node's `base64url` drops it, and Gaian answers 401.

## What your screens should say

**Before the payment, show the three pictures**, large, with their names. The person who is paid sees the same three in their own app, so one question is enough: "Which pictures do you see?" A typing mistake, or a number that has changed hands, shows at once.

| When                             | Say                                                                                  |
| -------------------------------- | ------------------------------------------------------------------------------------ |
| The first payment to this person | "They see the same pictures. Ask them."                                              |
| `newWallet`, on that payment     | "This number came to this wallet less than 7 days ago."                              |
| `person` is `moved`              | "The same person as last time. They moved to another wallet."                        |
| `person` is `someone_else`       | "Careful: somebody else has this number now." Make paying the harder of the two ways |
| After `not_paid`                 | "Nothing was sent", and why. With `failed`, "Not paid": the network fee is gone      |
| After `unknown`                  | "Sent, and not confirmed yet", with the link. Do not offer to pay again              |

- Show your own users their three pictures next to their number, so that they can answer.
- Do not show the address for the payer to check. Nobody can, and the contract does.
- Keep the number out of addresses of pages, titles, logs and statistics.
- Say it before your users link a number: anybody who knows the number can find the wallet, and see what it does on Stellar.

## When something goes wrong

`reason` is made for your code, and `message` for your logs. If you call the contract yourself, the same things come as a number.

| `reason`            | Contract error | What happened                                              | What helps the person                                       |
| ------------------- | -------------- | ---------------------------------------------------------- | ----------------------------------------------------------- |
| `invalid_number`    |                | This cannot be a phone number                              | Ask for the country                                         |
| `not_found`         | 100            | Nobody has linked the number                               | Invite the person                                           |
| `expired`           | 101            | The link has ended                                         | Ask the person to link it again                             |
| `conflict`          | 102            | The services you trust name different wallets              | Do not pay                                                  |
| `person_changed`    | 140            | Somebody else has the number now                           | Ask the person for their new number                         |
| `recipient_changed` | 122            | The number went to another wallet since the payer said yes | Look it up again, and ask again                             |
| `new_owner`         | 123            | It came to this wallet less than 7 days ago                | Say so, and ask                                             |
| `rate_moved`        | 129            | The price moved by more than the payer allowed             | Show the new amount, and ask again                          |
| `no_rate`           | 127, 128       | The price feed has no fresh price                          | Offer to pay in dollars                                     |
| `not_enough`        | 10             | The payer does not have this much                          | Say how much is missing                                     |
| `no_line`           | 13             | One of the two wallets cannot hold this asset              | Offer XLM                                                   |
| `no_account`        | 6              | One of the two wallets does not exist on this network      | Check which network the wallet is set to                    |
| `declined`          |                | The wallet did not sign, or an approval was refused        | Nothing: they may have said no                              |
| `not_included`      |                | No ledger took the payment, and none can any more          | Offer to try again                                          |
| `failed`            |                | A ledger took it and refused it. Only the fee was paid     | Look the number up again                                    |
| `rate_limited`      |                | Too many lookups from this address                         | Wait a minute; `resolvePhone` says how long in `retryAfter` |
| `unavailable`       |                | A service or the network could not be asked                | Try again in a moment                                       |

Functions that send one transaction (`createOrder`, `submitSigned` and others) throw a `MergenError` with the same `reason`, a `hint` for you, the contract's `code` and the `hash`. The reason `timeout` there is the same as `unknown` here: look the transaction up before you send anything again. [The SDK's list](../packages/sdk/README.md#when-something-goes-wrong) has all of them.

## Who you trust, and what this cannot do

- **For a real number, you trust Telegram.** It says who has the number, and a contract without a key checks that. Our word does not count for it, and we cannot take one offline. That is true since version 0.3.0. An older one still goes by our word for every number, real ones too. [What this does not do](#what-it-does-not-do), and why it is only for trying out today, is a list worth reading.
- **For a made-up number, you trust our number service.** It hands them out to whoever asks, so they say nothing about anybody. When it links one to the wrong wallet, the link is wrong. It cannot take a linked number and give it to somebody else at once: it can take the number offline, and then the number is kept for its owner for up to 7 days. The same is true of anybody else [who vouches with a key](#your-own-users-numbers).
- **The pictures protect you from the second payment on.** They stay with a person, and a new owner of the number has other ones. For the first payment, ask the person what they see.
- **Anybody who knows a number can find its wallet.** That is what it is for. The lookup service is asked blind and counts how often one address asks, which makes it slow to try out many numbers, and not impossible. It is ours, and it can refuse to answer. A wrong answer is noticed.
- **Payments on Stellar are public:** the amount, the note and both wallets.
- **The contracts are not audited.** They have no administrator, so nobody can change them, and a fix means new addresses.
- **Nothing on this page uses the main network.** What runs there is in the [README](../README.md#on-stellars-main-network), and how it got there in [scripts/mainnet](../scripts/mainnet/README.md).

## Costs, limits and versions

Mergen takes no fee. This is what Stellar charged on the test network on 2026-12-17, and for real numbers on 2026-12-23 and 24:

| What                                       | Who pays      | XLM           |
| ------------------------------------------ | ------------- | ------------- |
| A payment                                  | The payer     | 0.001         |
| Linking a number for a week                | Its owner     | 0.032         |
| Linking a real one for 30 days             | Its owner     | 0.03 to 0.06  |
| Moving or unlinking it                     | Its owner     | 0.002, 0.0004 |
| A standing order for 4 weeks, for 5 months | The payer     | 0.20, 0.98    |
| A budget for an assistant, for 30 days     | The payer     | 0.19          |
| A payment by the assistant                 | The assistant | 0.02          |

Opening a line for dollars holds back 0.5 XLM of the owner's own, which is part of Stellar's rules and comes back when the line is closed.

A made-up number of the demo stays linked for a week, and a real one for 30 days. The demo answers 60 lookups a minute and 2,000 a day from one address. Past that it answers 429 with `retryAfter`, the seconds to wait, and the SDK passes them on.

|                     | Version or address                                         |
| ------------------- | ---------------------------------------------------------- |
| `@mergenpay/*`      | 0.3.1, for Node 22.12 or newer and for browsers            |
| Stellar SDK         | `@stellar/stellar-sdk` 17.5, as a peer dependency          |
| Contracts           | `soroban-sdk` 30                                           |
| Directory           | `CAYS7RJY5DZUD2HOCENVGOPHNY6HNMEA6LQJDJOOPD72XOX4RVOC2ZZP` |
| Pay                 | `CC5SE2YCUM22JPMCK6Q26RYWRGCDRXTWGZOUEE2GOIIQFYDYCPMG6SJA` |
| Orders and budgets  | `CBW7KNQKOINWN42LY53T7Z3ZQF5ARDYPMMOFXCP7LSSXHSZJ55OXRAD6` |
| One gift per number | `CCFAR7KDAY6UNHH6QMPK6GTOYW3EOX6LU24P6Z6PUGZ66ZQFJ36VFZVY` |
| Made-up numbers     | `GDNNW4FTXVVXTPFDT5JJTPXPCGMP6U6QGOSRQAO3XYCQTZASL6YW4Z25` |
| Real numbers        | `CANRMO3V424M4JO2TXWJSSIQFP7F2DE6IABME7B6S7HM4LJ4SC3KP73Z` |

In code all of these are in `TESTNET_DEPLOYMENT` (the one for real numbers since 0.3.0), and as data in [contracts/deployments/demo.json](../contracts/deployments/demo.json). Stellar resets its test network from time to time. Then the addresses change, and a new version of the packages follows.

Does something not work in your app or wallet? Open an [issue](https://github.com/mericcintosun/mergen/issues).
