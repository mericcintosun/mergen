# @mergenpay/telegram-proof

Makes the proof that a phone number is somebody's, on their own device, from the answer that Telegram signs when they log in. A contract on Stellar checks the proof and takes the link, so nobody has to trust us for it. [How that works](../../docs/ARCHITECTURE.md#proving-a-real-number) is in the architecture document. What a proof shows, what is public and what stays private is in [circuits](../../circuits/README.md).

**Not audited, and for the test network only.** It is source code for this repository and not on npm. Vite and Node 24 read the TypeScript as it is.

| Entry                               | What is in it                                                                                                                                |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `@mergenpay/telegram-proof`         | `proofInputs`, from Telegram's answer to what the circuit asks for. `publicValues`, `PROOF_BYTES`, `CIRCUIT_KEY_SHA256` and types. No prover |
| `@mergenpay/telegram-proof/browser` | `browserProver()`, which makes proofs beside the page                                                                                        |
| `@mergenpay/telegram-proof/vite`    | `telegramProof()`, the plugin that a site with the prover needs                                                                              |
| `@mergenpay/telegram-proof/node`    | `proveInNode`, for tests and scripts                                                                                                         |
| `@mergenpay/telegram-proof/pretend` | A pretend Telegram, for tests and the sandbox. Its key is public on purpose                                                                  |

## In a web app

The plugin makes the large files that the prover needs. It also keeps more than 4 MB out of the finished site that nothing would ever ask for:

```ts
// vite.config.ts
import { telegramProof } from "@mergenpay/telegram-proof/vite";

export default defineConfig({ plugins: [telegramProof()] });
```

The prover goes to the SDK, which calls it at the right moment:

```ts
import { claimProvenNumber } from "@mergenpay/sdk";
import { browserProver } from "@mergenpay/telegram-proof/browser";

const prover = browserProver();
prover.prepare(); // while the person logs in: begins to fetch about 13 MB

const makeProof = prover.prove;
const result = await claimProvenNumber({ deployment, owner, salt, idToken, makeProof });
prover.close(); // gives the memory back, about 375 MB
```

- `prepare` never throws. When something went wrong, `prove` tries again, and says it if that does not help.
- `prove` rejects when this device cannot make the proof: a file did not arrive, there is no WebAssembly, the memory ran out, or it took longer than 3 minutes. The next call starts afresh. `claimProvenNumber` then answers `no_proof`.
- There is one proof at a time. A second call waits for the first.
- `close` ends everything. Whoever still waits for a proof gets an error.
- Nothing is logged or stored, and nothing leaves the device. Errors do not repeat what stands in Telegram's answer.

**Content security policy.** `script-src` needs `'wasm-unsafe-eval'`. For the rest `'self'` is enough, because every file comes from the site itself: `connect-src`, and `worker-src` if you name it. There is no `eval` and no `blob:` address.

**One thread.** More would be faster, but they need shared memory. A page only gets that with headers that cut it off from Telegram's login window.

## In Node

```ts
import { proveInNode } from "@mergenpay/telegram-proof/node";

const result = await claimProvenNumber({
  deployment,
  owner,
  salt,
  idToken,
  makeProof: proveInNode,
});
```

This is for tests and scripts. Whoever runs the prover sees the phone number, so do not run it on a server for other people.

## What a browser fetches

About 13 MB, once. The names change with what is in the files, so a browser can keep them for good.

| File                        | Bytes        | What it is                                                                          | From                           |
| --------------------------- | ------------ | ----------------------------------------------------------------------------------- | ------------------------------ |
| `bn254_g1.dat`              | 8,388,672    | 131,073 points that a proof is made with: one for each step that fits, and one more | Aztec's server                 |
| `barretenberg.wasm.gz`      | 2,552,701    | Makes the proof                                                                     | `@aztec/bb.js`                 |
| `acvm_js_bg.wasm.gz`        | 1,078,866    | Solves the circuit for one answer                                                   | `@noir-lang/acvm_js`           |
| `telegram-number.json`      | 574,628      | The compiled circuit                                                                | [circuit](circuit), in git     |
| `noirc_abi_wasm_bg.wasm.gz` | 252,490      | Reads and writes the circuit's inputs                                               | `@noir-lang/noirc_abi`         |
| The worker                  | about 65,000 | The script that runs all of this                                                    | [src/worker.ts](src/worker.ts) |
| `bn254_g2.dat`              | 128          | One more point, which belongs to the others                                         | [src/files.ts](src/files.ts)   |

The files from elsewhere are in `files/`, which git ignores. `pnpm --filter @mergenpay/telegram-proof build` makes what is missing, and so do the plugin and the prover for Node by themselves. [src/files.ts](src/files.ts) has a SHA-256 for each. It checks them every time. A wrong one is made again, and the build stops when that does not help.

The points are the only thing that comes from the network. They are fetched once on each computer and kept in `node_modules/.cache/mergen-telegram-proof`. They come from Ignition, a public ceremony that Aztec held in 2019. Proofs are sound as long as one of the many people who took part threw their secret away.

The browser build of `@aztec/bb.js` is not used. It holds its program as text, once for one thread and once for several, 3.4 MB each. It also tries out `new Function`, which a strict policy forbids. [src/barretenberg.ts](src/barretenberg.ts) runs the program for one thread directly.

## Time and memory

Measured on a laptop with an M4, on 23 December 2026. We have not measured a phone.

| Where                        | The first proof, with loading | Another one | Threads |
| ---------------------------- | ----------------------------- | ----------- | ------- |
| Chromium                     | 5.3 to 5.6 seconds            | 4.9         | 1       |
| WebKit, the engine of Safari | 8.0 to 9.3 seconds            | 7.6         | 1       |
| Node 24                      | 2.8 to 3.0 seconds            | The same    | 4       |

The site was on the same laptop, so the time for 13 MB over a network comes on top. The program takes 375 MB of memory for the first proof and 391 MB for a second one.

## Check it

```sh
pnpm --filter @mergenpay/telegram-proof test        # about 10 seconds
pnpm --filter @mergenpay/telegram-proof typecheck
pnpm circuit:check                                  # the compiled circuit and its key belong to circuits/telegram-number
```

The tests give the circuit answers to accept and answers to refuse, make two real proofs and check them with the key that the contract has built in. One proof is made by the browser's program, but in Node. [own-number.spec.ts](../../apps/web/e2e/own-number.spec.ts) links a number in a real browser.

## Versions and licences

`@aztec/bb.js` 0.87.0 and `@noir-lang/*` 1.0.0-beta.9 belong together, with each other and with the checker in the contract. Never raise one alone: [circuits](../../circuits/README.md#the-versions-belong-together) says why.

This package is under the MIT licence, as the repository is. A site that is built with it also has these in it: `@aztec/bb.js` (MIT), `@noir-lang/noir_js` and `@noir-lang/noirc_abi` (MIT or Apache-2.0), `@noir-lang/acvm_js` (MIT), `pako` (MIT and Zlib), and the compiled circuit, which has [SHA-256 by the Noir project](../../circuits/vendor/sha256/NOTICE) (Apache-2.0) in it.
