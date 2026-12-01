/**
 * lint_imports.ts — Fails on two kinds of import in src/ and tests/:
 *
 * - A "../" relative import. Internal codebase imports use the "@" import-map alias.
 * - Reading code that can reach an action. Only src/actions/ and the `send` command may import src/actions/, and only
 *   src/cli.ts may import the `send` command, so `ls`, `show`, `watch`, `web`, the live view, and src/core cannot.
 *
 * Run with `bun scripts/lint_imports.ts` from the repository root.
 */

import { readdir, readFile } from "node:fs/promises";
import { join, posix } from "node:path";
import process from "node:process";

const ROOTS = ["src", "tests"];
const PATTERN = /from\s+["']\.\.\//;
const SPECIFIER = /(?:from\s+|import\s*\(\s*|import\s+)["']([^"']+)["']/g;
const SEND = "src/commands/send.ts";

/** Where an import inside src/ points, as a path from the repository root, or undefined for packages. */
function target(file: string, specifier: string): string | undefined {
  if (specifier.startsWith("@/")) return posix.join("src", specifier.slice(2));
  if (specifier.startsWith(".")) return posix.join(posix.dirname(file), specifier);
  return undefined;
}

function allowed(file: string, to: string): boolean {
  if (to.startsWith("src/actions/")) return file.startsWith("src/actions/") || file === SEND;
  if (to === SEND) return file === "src/cli.ts";
  return true;
}

let violations = 0;
const fail = (message: string) => (console.error(message), violations++);

for (const root of ROOTS) {
  for (const entry of await readdir(root, { recursive: true })) {
    if (!entry.endsWith(".ts")) continue;
    const path = join(root, entry);
    const file = path.replaceAll("\\", "/");
    const text = await readFile(path, "utf8");
    for (const [i, line] of text.split("\n").entries()) {
      if (PATTERN.test(line)) fail(`${file}:${i + 1}: relative import: ${line.trim()}`);
      if (!file.startsWith("src/")) continue; // Tests may import anything.
      for (const [, specifier = ""] of line.matchAll(SPECIFIER)) {
        const to = target(file, specifier);
        if (to && !allowed(file, to)) fail(`${file}:${i + 1}: reading code must not import ${to}`);
      }
    }
  }
}

if (violations > 0) {
  console.error(`\nERROR: Found ${violations} import violation(s). Use the "@" alias, and keep actions in send.`);
  process.exitCode = 1;
} else {
  console.log("OK: no relative ../ imports, and only send reaches src/actions/");
}
