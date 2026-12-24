/**
 * What a Vite site needs to have the prover in it: `plugins: [telegramProof()]`.
 *
 * - The large files are made before they are looked for (files.ts). A build waits for them. The
 *   dev server does not: one of them is fetched, and a site can be worked on without it.
 * - The two packages of Noir name an unpacked program each. The worker has them packed, so
 *   these 4 MB would lie in the finished site without ever being asked for.
 * - The dev server hears at once about the packages that only the worker uses. It would
 *   otherwise come across them during the first proof, and could load the page again.
 */
import { makeFiles } from "./files.ts";

const WORKER_PACKAGES = ["@noir-lang/acvm_js", "@noir-lang/noir_js", "@noir-lang/noirc_abi"];

/** Inside those packages, the line that names the unpacked program. */
const NAMES_A_PROGRAM = /new URL\('\w+\.wasm', import\.meta\.url\)/;

const leaveOutUnpacked = {
  name: "mergen:telegram-proof-worker",
  enforce: "pre" as const,
  transform(code: string, id: string) {
    if (!/@noir-lang\/(acvm_js|noirc_abi)\/web\/\w+\.js$/.test(id)) return null;
    return { code: code.replace(NAMES_A_PROGRAM, "undefined"), map: null };
  },
};

/** Everything of the site works without the files, except to link a number of one's own. */
const warn = (error: Error) =>
  console.warn(`${error.message} Linking your own number does not work until it is there.`);

/** A Vite plugin. Its type is written out: this package does not depend on Vite. */
export function telegramProof() {
  return {
    name: "mergen:telegram-proof",
    async config(_config: object, { command }: { command: "build" | "serve" }) {
      if (command === "build") await makeFiles();
      // A site's unit tests read its configuration too, and they need none of the files.
      else if (!process.env.VITEST) void makeFiles().catch(warn);
      return {
        worker: { plugins: () => [leaveOutUnpacked] },
        optimizeDeps: {
          include: WORKER_PACKAGES.map((name) => `@mergenpay/telegram-proof > ${name}`),
        },
      };
    },
  };
}
