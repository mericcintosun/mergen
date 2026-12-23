# Somebody links their own phone number

A real phone number can only be paid once its owner has linked it. This is how that works without anybody's word for it: Telegram signs who has the number, the person's own device makes a zero-knowledge proof about that, and a contract on Stellar checks both. Then somebody else pays the number.

The program that makes the proof is not on npm yet, so this example runs in a checkout of the repository, with Node 24:

```sh
pnpm install
pnpm build:packages
node examples/real-number/link.mjs
```

```text
Making two wallets with free test money…
Making the proof that +12125550151 is theirs…
Linked until 2027-01-22: bread, bus, frog
Vouched for by the contract CAOZWYWSYCFBKKRDCLAYENOL45MIOMY63YKZUT22RNLO2X4VCEZGDQ2I
paid https://stellar.expert/explorer/testnet/tx/…
Unlinked.
```

- **The login is a pretend one,** and the number is made up, so nobody needs a phone for this. The [pretend Telegram](../../packages/telegram-proof/src/pretend-telegram.ts) has a key that everybody can read, and the contract used here goes by that key. So its word means nothing. The contract of the public demo has the key of the real Telegram. The rest is the same.
- **No server sees the number.** The lookup service gets a blinded point, and Stellar gets Telegram's signature and the proof. Neither shows the number.
- **It is for trying out.** Nobody has audited the contract or the circuit, and the tools that make the proofs have [known mistakes](../../SECURITY.md#known-and-not-solved-yet).
- **In a page,** the login is a window of Telegram's, and `browserProver()` makes the proof. [The guide](../../docs/INTEGRATE.md#real-phone-numbers) says what an app has to do, and what this does not promise.
- **Linking cost 0.04 XLM,** and doing it again before the link ends 0.01. Both were measured on the test network on 2026-12-23. The proof took about 3 seconds in Node, 5.3 in Chromium and 8.8 in WebKit, on one new laptop with an M4 chip. No phone has been measured.
- **The first run may take longer.** On a computer that has never made such a proof, it fetches 8 MB of points from a public ceremony that Aztec held in 2019.
