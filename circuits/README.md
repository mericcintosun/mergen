# circuits: what a proof about Telegram's answer shows

One circuit, written in [Noir](https://noir-lang.org). When somebody logs in with Telegram, their own device uses it to prove this:

> Telegram's answer names the phone number behind this identifier, and it was made for this wallet.

The answer, with the number in it, goes from Telegram to that device and no further. The contract [telegram-attester](../contracts/telegram-attester/src/lib.rs) checks Telegram's signature and the proof, and only then the directory takes the link. [Proving a real number](../docs/ARCHITECTURE.md#proving-a-real-number) has the whole way, and what everybody still has to trust.

| Folder                                         | What it is                                                          |
| ---------------------------------------------- | ------------------------------------------------------------------- |
| [telegram-number](telegram-number/src/main.nr) | The circuit. Its comments say why each check is there               |
| [vendor/sha256](vendor/sha256/NOTICE)          | SHA-256 by the Noir project, version 0.3.0, copied in and unchanged |

**Nobody has audited the circuit. It is for the test network only.** [How sure we are](#how-sure-we-are) says what we have checked, and what that cannot show.

## What it proves

A proof shows that somebody has a text, a salt and a pepper for which all of this is true:

1. The SHA-256 of the text is `signed`, and nothing stands behind the letters that were hashed.
2. The part behind the text's one dot says that it is from Telegram's login (`iss`), for the bot `app` (`aud`), and made at `made_at` (`iat`).
3. Its nonce is SHA-256( `tie` ‖ salt ).
4. It has a phone number of 7 to 15 digits that does not begin with a zero. Nowhere does it say that the number is not verified.
5. `identifier` is SHA-256( "mergen/v2/id" ‖ key version ‖ pepper ‖ that number ).

### What is public

| Value        | Numbers | What it is                                           |
| ------------ | ------- | ---------------------------------------------------- |
| `signed`     | 2       | SHA-256 of the answer, which is what Telegram signed |
| `identifier` | 2       | What the directory keeps the number under            |
| `tie`        | 2       | Stands for one wallet, one network and one contract  |
| `app`        | 1       | The Telegram bot that the person logged in to        |
| `made_at`    | 1       | When Telegram made the answer, in seconds since 1970 |

This is their order, and each has 32 bytes. A hash is two numbers of 16 bytes, because 32 bytes can be larger than the field that the circuit counts in.

### What is private

The answer itself, with the phone number and the person's Telegram id, and its length. Where in it each claim stands. The salt, the pepper and the version of its key. The proof is of the kind that hides them (zero knowledge).

`signed` does not give the number away either. Whoever wanted to try all numbers against it would need the nonce, and to work that out they would need the salt.

Two parties can tell who is behind a proof. Telegram knows the answer that it signed, so it can look for the hash on the ledger and find the wallet. Whoever has the lookup key, which in the demo is us, can try every number until one gives the public `identifier`.

### What it does not prove

- **That Telegram signed the answer.** The circuit does not look at the signature. The contract checks it, over `signed`. Without that, a proof says nothing: anybody can write such a text.
- **That the answer is new.** The contract compares `made_at` with its clock.
- **That the pepper is the right one.** With a wrong one, a person gets another identifier for their own number, and nobody ever looks for it. So one number can have several identifiers. That is harmless when somebody pays a number that they know. A contract that gives something once for each number must not go by these proofs.
- **That the wallet agrees.** It approves the link on its own.

## Build and check it

```sh
pnpm circuit:check   # compiles the circuit, makes its key, and compares both with the files below; changes nothing
pnpm circuit:build   # the same, and writes the files
pnpm --filter @mergenpay/telegram-proof test   # what the circuit accepts and refuses, and real proofs
```

They need the installed packages and nothing else, so no `nargo` and no `bb`. The first two take about 6 seconds on a laptop, and the tests about 15. The first one on a computer also fetches 16.8 MB of [points](../packages/telegram-proof/README.md#what-a-browser-fetches) from Aztec's server.

| File                                                                            | What it is                                                | SHA-256                                                            |
| ------------------------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------ |
| [telegram-number.json](../packages/telegram-proof/circuit/telegram-number.json) | The compiled circuit, which the prover runs, with its key | `5541feb7d35b120e5ca44320a633f769b421c3e94016664c286e72edd3d58f6c` |
| [vk.bin](../contracts/telegram-attester/circuit/vk.bin)                         | Its key, 1,888 bytes. The contract has it built in        | `68d2cfbcfe17f17edc5ea0bd7e72a6d5de908fb3e06c60f2e060722e59aef20f` |

The key stands for the circuit: a proof fits it only when it was made with this circuit. Ask the contract on Stellar for its `circuit`, and it answers with the second hash.

## Sizes and times

| What              | How much                                                                                                                   |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Steps             | 210,661, and 262,144 fit. The next larger size has twice as many                                                           |
| Telegram's answer | Up to 1,792 letters. The one real answer that we have looked at had 676, for a short name. Each 64 letters are 6,738 steps |
| A proof           | 9,536 bytes, however long the answer is                                                                                    |
| Making it         | On a laptop with an M4: about 5 seconds in Chromium, 6 to 7 in WebKit, both in one thread, and 2 in Node with four         |
| Memory for that   | About 310 MB in a browser                                                                                                  |

Telegram's answer has the person's full name, and then the first and the last name again. So each letter of it stands there twice, and every letter outside ASCII is written as six. The room is for a full name of about 420 letters, or of about 70 that are not ASCII. A longer answer cannot be proved, and the prover says so before it tries.

## The versions belong together

| Part                                                       | Version                              | What it does                                                           |
| ---------------------------------------------------------- | ------------------------------------ | ---------------------------------------------------------------------- |
| `@noir-lang/noir_wasm`                                     | 1.0.0                                | Compiles the circuit                                                   |
| `@noir-lang/noir_js`, with `acvm_js` and `noirc_abi`       | 1.0.0                                | Solves it for one answer                                               |
| `@aztec-foundation/bb.js` (Barretenberg)                   | 6.1.0                                | Makes the key and the proofs: UltraHonk with Keccak and zero knowledge |
| `ultrahonk_soroban_verifier`, a Rust library by Nethermind | 0.2.0-beta.1, for Barretenberg 6.1.0 | Checks the proofs, inside the contract                                 |

They are pinned to exactly these. The checker was written for the proofs of this Barretenberg, and this is the Noir that goes with it. Another version can make another key or another form of proof, and then the contract refuses what comes out. So never raise one alone, and none without `pnpm circuit:check` and the contract's tests. This is also why the repository's rule against beta versions does not hold here.

The price: a mistake that a later version repairs stays in these.

## A changed circuit needs a new contract

The circuit is frozen. The contract on Stellar has the key built in, and nobody can change that contract. Another circuit has another key, even when it proves the same. It needs a new contract, and then everybody has to link their number again. So change it for a mistake, and not to tidy up. [AGENTS.md](../AGENTS.md#the-circuit-and-its-contract) has the steps.

## How sure we are

**Not audited.** We wrote the circuit, and nobody outside has looked for mistakes in it. A mistake could let somebody link a number that is not theirs. The checker in the contract is the crate [`ultrahonk_soroban_verifier`](https://crates.io/crates/ultrahonk_soroban_verifier/0.2.0-beta.1) by Nethermind. It says that OpenZeppelin's audit covers its version 0.1 only: so not the port to Barretenberg 6.1, and not proofs that hide something, which all of ours are. Noir says of its own release 1.0.0 that it is "not fully audited and is not recommended for use in production". [What else is known](../SECURITY.md#known-and-not-solved-yet), also about the curve under the proofs.

**What the tests show.** [circuit.test.ts](../packages/telegram-proof/src/circuit.test.ts) gives the circuit answers that it has to accept, of every kind and length that we could think of. It then tries 53 things that have to fail, and looks at the reason each time: a number that is added behind the signed text, one inside a person's name, an answer for another wallet, and so on. [prove.test.ts](../packages/telegram-proof/src/prove.test.ts) makes real proofs and checks them with the key in the contract.

**What they cannot show.** They put false inputs into the program that solves the circuit, and that program works everything else out honestly. A real cheat would not use it. They could choose every value in between as well, and would look for one that the circuit forgets to check. Tests do not find such a gap. An audit might.

**The compiler prints no warnings** for the circuit. `pnpm circuit:check` counts them. With the library and the compiler before, there were four, all about the library. One thing in `vendor/sha256` still deserves a look. That library lets two helpers work outside of the proof, which saves steps: `build_msg_block_helper` cuts the text into blocks, and `encode_len` writes the length of the text as two numbers. What a helper gives is not proved, so the library has to compare it with the text inside the proof.

- We read the code. `build_msg_block` makes each word of each block again from the letters, with zeros from the length on, and compares it with the helper's. `attach_len_to_msg_block` compares the two numbers with the length.
- We did not try it by hand with this version. With version 0.1.4, which stood here before, we changed the words that its helpers gave, one bit at a time, 2,592 times, and the circuit refused every one. Version 0.3.0 has other helpers, so that trial shows nothing about today's code.

That was our own look at it, and it does not replace somebody else's. The library calls itself experimental. An open report in its tracker, [issue 61](https://github.com/noir-lang/sha256/issues/61), says that an earlier pre-release of the compiler flagged `sha256_var`. Nobody has answered it.
