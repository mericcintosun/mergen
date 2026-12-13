/**
 * package.json lists the modules that do something just by being loaded ("sideEffects").
 * The build drops every other module whose exports nobody uses, which keeps the country
 * picker and the command menu off the public pages.
 *
 * The list has to be complete. A module that acts on load and is missing from it can be
 * dropped without any error: leaving out src/i18n/index.ts, which starts the copy, gave a
 * production build that was a blank page, while `pnpm dev` worked. This test finds such
 * modules in the source and compares.
 */
import ts from "typescript";
import { describe, expect, it } from "vitest";
import pkg from "../package.json";

const sources = import.meta.glob<string>(
  ["./**/*.{ts,tsx}", "!./**/*.test.{ts,tsx}", "!./**/*.d.ts"],
  {
    query: "?raw",
    import: "default",
    eager: true,
  },
);

/** Top-level statements that run when the module is loaded, leaving out "use client". */
function actsOnLoad(path: string, code: string): boolean {
  const kind = path.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const file = ts.createSourceFile(path, code, ts.ScriptTarget.Latest, false, kind);
  return file.statements.some((statement) => {
    if (ts.isExpressionStatement(statement)) return !ts.isStringLiteral(statement.expression);
    return (
      ts.isIfStatement(statement) ||
      ts.isTryStatement(statement) ||
      ts.isBlock(statement) ||
      ts.isIterationStatement(statement, false)
    );
  });
}

describe("the sideEffects list in package.json", () => {
  it("names every module that acts when it is loaded, and no other", () => {
    const found = Object.entries(sources)
      .filter(([path, code]) => actsOnLoad(path, code))
      .map(([path]) => path.replace("./", "./src/"))
      .sort();
    const listed = pkg.sideEffects.filter((entry) => !entry.endsWith(".css")).sort();
    expect(listed).toEqual(found);
  });

  it("keeps the stylesheets", () => {
    expect(pkg.sideEffects).toContain("**/*.css");
  });
});
