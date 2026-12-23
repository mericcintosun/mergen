/**
 * The pretend Telegram belongs to the sandbox. These tests read the site's own configuration,
 * the way a build does, once for each of the two. The build of the public site looks for it once
 * more in what it has written (vite.complete.ts).
 */
import type { PluginOption } from "vite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isPretend } from "./vite.complete.ts";
import config from "./vite.config.ts";

afterEach(() => vi.unstubAllEnvs());

/** The names of the plugins that a build for `deployment` runs with. */
async function pluginsFor(deployment: string): Promise<string[]> {
  vi.stubEnv("VITE_MERGEN_DEPLOYMENT", deployment);
  const { plugins } = await config({ mode: "production", command: "build" });
  const flat = ((await Promise.all((plugins ?? []) as PluginOption[])) as unknown[]).flat(9);
  return flat.flatMap((plugin) => (plugin ? [(plugin as { name: string }).name] : []));
}

describe("the pretend Telegram", () => {
  it("is a page of a build for the sandbox, and of no build for the public", async () => {
    expect(await pluginsFor("")).toContain("mergen:pretend-telegram");
    expect(await pluginsFor("sandbox")).toContain("mergen:pretend-telegram");
    const forEverybody = await pluginsFor("demo");
    expect(forEverybody).not.toContain("mergen:pretend-telegram");
    expect(forEverybody).toContain("mergen:complete-build");
  });

  it("is noticed when it gets into the public one by another way", () => {
    expect(isPretend("pretend-telegram.html", "")).toBe(true);
    expect(isPretend("assets/index-Ab1.js", 'open("/pretend-telegram?nonce=1")')).toBe(true);
    expect(isPretend("assets/index-Ab1.js", "<h1>Pretend Telegram</h1>")).toBe(true);
    expect(isPretend("assets/index-Ab1.js", "https://oauth.telegram.org/auth")).toBe(false);
  });
});
