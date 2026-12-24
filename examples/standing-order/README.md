# A standing order to a person

"5 XLM every week, four times", to a person and not to an address. The payer signs once. On each date anybody may trigger the payment, and it can only go to that person, in the wallet their number leads to on that day.

```sh
npm install
npm start
```

```text
Paid the first: true
3 to go, the next on Thu Dec 24 2026
Stopped. Orders left: 0
```

- **The money stays in the payer's wallet** until a payment is made. If there is too little in it on the day, that payment fails and can be tried again.
- **Who triggers it?** Anybody with an XLM account: `runOrder` from a scheduled job of your own, or `askToRunOrder`, which asks the number service. This example uses the contracts of the public demo. There [a job of ours](../../.github/workflows/orders.yml) looks for due payments twice a day as well.
- **The number has to be linked on the day.** When its link has ended, the payment waits, at most until the next one is due. It goes out once the same wallet has linked the number again.
- **If the number changes hands,** the order pays nobody. If the person moves the number to another wallet of theirs, the money follows them.
- **Setting this one up cost 0.2 XLM,** because Stellar charges for keeping an order stored until its last payment: five months cost about 1 XLM. Each payment cost 0.001 XLM. Measured on the test network on 2026-12-17.
