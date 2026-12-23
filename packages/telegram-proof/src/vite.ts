/**
 * What a Vite site needs to have the prover in it: `plugins: [telegramProof()]`.
 *
 * It makes the large files before they are looked for (see scripts/files.mjs), and names the
 * parts that only the worker uses. The dev server would otherwise find those at the first
 * proof, and load the page again in the middle of it.
 */
import { makeFiles } from "../scripts/files.mjs";

const PARTS = ["@noir-lang/acvm_js", "@noir-lang/noir_js", "@noir-lang/noirc_abi"];

/** A Vite plugin. This package does not need Vite itself, so the type is written out. */
export function telegramProof() {
  return {
    name: "mergen:telegram-proof",
    async config(_config: object, { command }: { command: "build" | "serve" }) {
      // Tests of the site read its configuration too. They need no prover.
      if (command === "build" || !process.env.VITEST) await makeFiles();
      return {
        optimizeDeps: { include: PARTS.map((name) => `@mergenpay/telegram-proof > ${name}`) },
      };
    },
  };
}
