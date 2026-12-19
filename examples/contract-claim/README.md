# One gift for each phone number

A contract of somebody else's can ask the directory who a number belongs to. This one gives a small gift once for each phone number, and it never learns a number.

```sh
npm install
npm start
```

```text
Making a test wallet and linking a made-up number to it…
+447700900… leads to G…
First claim:  Got it. https://stellar.expert/explorer/testnet/tx/…
Second claim: Refused: …
```

The contract is [contracts/examples/one-per-number](../../contracts/examples/one-per-number/src/lib.rs), about a hundred lines of Rust. It needs one crate of ours, `mergen-interface`:

```toml
[dependencies]
mergen-interface = { git = "https://github.com/mericcintosun/mergen" }
```

What it counts is **numbers, not people**, and it can only be as good as the service that vouches for them. On the demo the numbers are made up, so anybody can have another one. With numbers that people had to prove, a second gift takes a second phone.
