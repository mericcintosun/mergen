import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

/**
 * Test double for the ATTESTER service binding. It answers POST /v1/lookup from an in-memory
 * map, and tests drive it through POST /__test/{set,clear,down,up}. Fictional numbers only.
 */
const records = new Map<string, string>();
let down = false;

async function attesterDouble(request: Request): Promise<Response> {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const { pathname } = new URL(request.url);
  if (pathname === "/__test/set") {
    const { number, owner } = (await request.json()) as { number: string; owner: string };
    records.set(number, owner);
    return json({ ok: true });
  }
  if (pathname === "/__test/clear") {
    const { number } = (await request.json()) as { number: string };
    records.delete(number);
    return json({ ok: true });
  }
  if (pathname === "/__test/down") {
    down = true;
    return json({ ok: true });
  }
  if (pathname === "/__test/up") {
    down = false;
    return json({ ok: true });
  }
  if (pathname === "/v1/lookup") {
    if (down) return json({ error: "unavailable" }, 503);
    const { number } = (await request.json()) as { number: string };
    if (!/^\+[1-9][0-9]{6,14}$/.test(number)) return json({ error: "invalid_number" }, 400);
    const owner = records.get(number);
    return owner ? json({ status: "found", record: { owner } }) : json({ status: "none" });
  }
  return json({ error: "not_found" }, 404);
}

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: { serviceBindings: { ATTESTER: attesterDouble } },
    }),
  ],
});
