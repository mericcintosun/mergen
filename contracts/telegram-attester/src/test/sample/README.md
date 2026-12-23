# Samples of the proof checker (temporary)

These files are not ours, and they are not about our circuit. They are here until the proofs of `circuits/telegram-number` are made again with the new tools. [checker_sample.rs](../checker_sample.rs) uses them and says when this folder goes.

They are the committed samples of the checker's own repository, [NethermindEth/rs-soroban-ultrahonk](https://github.com/NethermindEth/rs-soroban-ultrahonk), unchanged, from `circuits/<name>/fixtures/` at commit `f5b60dde0eee88506598aaea8b5a2881d6666129`. That is the commit which the crate `ultrahonk_soroban_verifier` 0.2.0-beta.1 names as its source. The repository is under the MIT or the Apache 2.0 licence, whichever the user chooses.

Each folder has the key of a circuit (`vk`), its public values (`public_inputs`) and a proof that hides the private ones (`zk.proof`), made with Noir 1.0.0 and Barretenberg 6.1.0. `fib_chain` has its key only.

| Folder           | Rows of the circuit | SHA-256 of `zk.proof`                                              |
| ---------------- | ------------------- | ------------------------------------------------------------------ |
| `simple_circuit` | 2^5                 | `c63a6ec426cef3307cacb59d4157da8fcacd37eac0a699b802c591f9ec4a39f1` |
| `coverage`       | 2^16                | `d67b11c73f4e190f4cf658b8529e5161ef606b55debd7e51178e254789cb17d9` |
| `recursive`      | 2^20                | `4fe73c766be9f106ea0146906f76288d0ddd91b648724b3629150663f9f38fda` |
