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

What it counts is **numbers, not people**, and it can only be as good as whoever vouches for them. On the demo the numbers are made up, so anybody can have another one.

**Give a contract like this an attester with a key,** who works out the identifier of each number. Not the contract that vouches for [real phone numbers](../../docs/INTEGRATE.md#real-phone-numbers): it knows that a number is somebody's, and not that the number has only one identifier. One person could come with another one again and again. That harms no payment, because nobody looks for those, but a gift for each of them would be given.
