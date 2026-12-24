/**
 * Which page to log in at is in which build: the pretend Telegram belongs to the sandbox, and the
 * practice login to the public site. The first tests read the site's own configuration, the way a
 * build does, once for each of the two. A build looks once more at what it has written
 * (vite.complete.ts), and the others are about what it looks for.
 */
/// <reference types="vite/client" />
import { readFileSync } from "node:fs";
import path from "node:path";
import type { PluginOption } from "vite";
import { afterEach, describe, expect, it, vi } from "vitest";
import vercel from "../../vercel.json";
import { practiceLogin, telegramLogin } from "./src/lib/deployment.ts";
import { practice as en } from "./src/i18n/en/practice.ts";
import { practice as es } from "./src/i18n/es/practice.ts";
import { practice as tr } from "./src/i18n/tr/practice.ts";
import { isPretend, loginPageProblems, type BuiltFile } from "./vite.complete.ts";
import config from "./vite.config.ts";
import { PRACTICE_PATH, PRACTICE_POLICY } from "./vite.practice-login.ts";

afterEach(() => vi.unstubAllEnvs());

/** The names of the plugins that a build for `deployment` runs with. */
async function pluginsFor(deployment: string): Promise<string[]> {
  vi.stubEnv("VITE_MERGEN_DEPLOYMENT", deployment);
  const { plugins } = await config({ mode: "production", command: "build" });
  const flat = ((await Promise.all((plugins ?? []) as PluginOption[])) as unknown[]).flat(9);
  return flat.flatMap((plugin) => (plugin ? [(plugin as { name: string }).name] : []));
}

describe("the page to log in at without a Telegram account", () => {
  it("is the pretend Telegram in a build for the sandbox, and in no build for the public", async () => {
    for (const sandbox of ["", "sandbox"]) {
      const plugins = await pluginsFor(sandbox);
      expect(plugins).toContain("mergen:pretend-telegram");
      expect(plugins).not.toContain("mergen:practice-login");
    }
    const forEverybody = await pluginsFor("demo");
    expect(forEverybody).not.toContain("mergen:pretend-telegram");
    expect(forEverybody).toContain("mergen:practice-login");
    expect(forEverybody).toContain("mergen:complete-build");
  });

  it("has the address that the app opens", () => {
    expect(practiceLogin).toBe(PRACTICE_PATH);
    // The tests run as the sandbox does.
    expect(telegramLogin).toBe("/pretend-telegram");
  });
});

describe("the pretend Telegram", () => {
  it("is noticed when it gets into the public build by another way", () => {
    expect(isPretend("pretend-telegram.html", "")).toBe(true);
    expect(isPretend("assets/index-Ab1.js", 'open("/pretend-telegram?nonce=1")')).toBe(true);
    expect(isPretend("assets/index-Ab1.js", "<h1>Pretend Telegram</h1>")).toBe(true);
    expect(isPretend("assets/index-Ab1.js", "https://oauth.telegram.org/auth")).toBe(false);
  });
});

describe("a finished build for the public", () => {
  const KNOWN_KEY = "/repo/packages/telegram-proof/src/pretend-telegram.ts";
  const app: BuiltFile = {
    fileName: "assets/index-Ab1.js",
    text: 'open("/practice-login?nonce=1")',
    modules: ["/repo/apps/web/src/main.tsx"],
  };
  const script: BuiltFile = {
    fileName: "assets/practice-login-Cd2.js",
    text: [en, es, tr].map(({ notTelegram }) => notTelegram).join(),
    modules: [KNOWN_KEY, "/repo/apps/web/src/practice-login.ts"],
  };
  const page: BuiltFile = {
    fileName: "practice-login.html",
    text: `<meta name="robots" content="noindex" /><meta content="${PRACTICE_POLICY}" />
      <script src="/${script.fileName}"></script>`,
    modules: [],
  };
  const problems = (...files: BuiltFile[]) => loginPageProblems(files, true);

  it("has the practice login, and the key that everybody knows in no other place", () => {
    expect(problems(app, script, page)).toEqual([]);
    expect(problems(app)).toHaveLength(1);
    expect(problems(app, script)).toHaveLength(1);
    expect(problems(app, page)).toHaveLength(1);
    // Such as an app that signs by itself, or one that runs the page's script.
    const signs = { ...app, modules: [...app.modules, KNOWN_KEY] };
    expect(problems(signs, script, page)).toEqual([expect.stringContaining(app.fileName)]);
    const runs = { ...app, text: `import("./practice-login-Cd2.js")` };
    expect(problems(runs, script, page)).toEqual([expect.stringContaining(app.fileName)]);
    // And nothing of the sandbox.
    const plays = { ...app, text: 'open("/pretend-telegram")' };
    expect(problems(plays, script, page)).toEqual([expect.stringContaining("sandbox only")]);
  });

  it("has a page that says what it is, that nobody finds by searching, and that sends nothing", () => {
    const without = (part: string) =>
      problems(app, script, { ...page, text: page.text.replace(part, "") });
    expect(without("noindex")).toHaveLength(1);
    expect(without("connect-src 'none'")).toHaveLength(1);
    expect(without("form-action 'none'")).toHaveLength(1);
    expect(without(script.fileName)).toHaveLength(1);
    for (const { notTelegram } of [en, es, tr]) {
      const silent = { ...script, text: script.text.replace(notTelegram, "") };
      expect(problems(app, silent, page), notTelegram).toEqual([
        expect.stringContaining(notTelegram),
      ]);
    }
  });

  it("leaves that page out of the sandbox, whose Telegram is a pretend one already", () => {
    expect(loginPageProblems([app, script, page], false)).toHaveLength(1);
    const pretend = { fileName: "pretend-telegram.html", text: "Pretend Telegram", modules: [] };
    expect(loginPageProblems([app, pretend], false)).toEqual([]);
  });
});

describe("the policy of the practice login", () => {
  const read = (policy: string) =>
    new Map(
      policy
        .split(";")
        .map((part) => part.trim().split(/\s+/))
        .map(([k, ...v]) => [k!, v]),
    );
  const own = read(PRACTICE_POLICY);
  const everyPage = vercel.headers.find((rule) => rule.source === "/(.*)")!.headers;
  const host = read(everyPage.find(({ key }) => key === "Content-Security-Policy")!.value);

  it("lets the page ask no server for anything, and send no form", () => {
    for (const name of ["default-src", "connect-src", "form-action", "base-uri"]) {
      expect(own.get(name), name).toEqual(["'none'"]);
    }
    // Its scripts are files of the site: not one line in the page, and no text made into a script.
    expect(own.get("script-src")).toEqual(["'self'"]);
  });

  it("asks for nothing that the host does not allow every page", () => {
    // A browser keeps to both policies, so what only one of them allows does not work.
    for (const [name, sources] of own) {
      const allowed = host.get(name) ?? host.get("default-src")!;
      for (const source of sources)
        if (source !== "'none'") expect(allowed, name).toContain(source);
    }
  });
});

describe("the stylesheet of the practice login", () => {
  /** The values that a block of a stylesheet in src/ gives names to, such as "--card". */
  function tokens(file: string, block: string): Map<string, string> {
    const css = readFileSync(path.join(import.meta.dirname, "src", file), "utf8");
    const inside = css.split(`\n${block} {\n`)[1]!.split("\n}")[0]!;
    const named = [...inside.matchAll(/(--[\w-]+):\s*([^;]+);/g)];
    return new Map(named.map(([, name, value]) => [name!, value!.replace(/\s+/g, " ")]));
  }

  it("has the colours of the app, in both looks", () => {
    for (const block of [":root", ".dark"]) {
      const app = tokens("index.css", block);
      const own = tokens("practice-login.css", block);
      expect(own.size).toBeGreaterThan(10);
      for (const [name, value] of own) expect(value, `${block} ${name}`).toBe(app.get(name));
    }
  });
});
