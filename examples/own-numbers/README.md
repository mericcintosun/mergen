# Your own users' numbers

An app that has checked its users' phone numbers can link them in the same directory, with a key of its own. Nobody has to allow it.

```sh
npm install
npm start
```

```text
Linked: +447700900321
paid https://stellar.expert/explorer/testnet/tx/…
For others the number is: none
```

- **Your server signs, the user links.** A voucher is for one number and one wallet, and lasts about 5 minutes. The user's own wallet writes the link with it, so neither side can link a number alone.
- **Payers choose whose word counts.** Records of different keys are kept apart. An app that puts your address into `deployment.attester` finds your users; every other app goes on as before. It then goes by your word for every number, so it does not find the ones that people have [linked with Telegram](../../docs/INTEGRATE.md#real-phone-numbers).
- **You carry the responsibility.** Whoever accepts your word trusts you to have checked the number, and to check it again when a link ends. Keep the key on your server: somebody who steals it can link numbers that nobody has linked yet, and take linked ones offline.
