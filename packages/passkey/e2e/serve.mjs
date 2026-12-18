// Serves the test page on localhost, which browsers treat as a secure address.
//
// Run: node e2e/serve.mjs [port]   (after `pnpm e2e:page`)

import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

const bundle = fileURLToPath(new URL("./dist/page.js", import.meta.url));
const PAGE = `<!doctype html><html lang="en"><title>loading</title><script type="module" src="/page.js"></script>`;

/** Starts the server and returns its address and a way to stop it. Port 0 takes a free one. */
export async function serve(port = 0) {
  const script = await readFile(bundle);
  const server = createServer((req, res) => {
    const isScript = req.url === "/page.js";
    res.setHeader("Content-Type", isScript ? "text/javascript" : "text/html; charset=utf-8");
    res.end(isScript ? script : PAGE);
  });
  await new Promise((resolve) => server.listen(port, "localhost", resolve));
  return { url: `http://localhost:${server.address().port}`, stop: () => server.close() };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { url } = await serve(Number(process.argv[2] ?? 5287));
  console.log(`The test page is at ${url}`);
}
