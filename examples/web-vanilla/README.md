# Pay a phone number from a web page

One page and about seventy lines of JavaScript. [Stellar Wallets Kit](https://stellarwalletskit.dev/) talks to the wallet, `payPhoneNumber` does the rest.

```sh
npm install
npm start
```

You need a Stellar wallet in your browser, set to the **test network** and with test dollars or test XLM in it. To pay in XLM, add `asset: "XLM"` to the call in [main.js](main.js).

What the page shows is the part worth copying: the three pictures of the person, which the person sees too, and a warning when the number belongs to somebody else than last time.
