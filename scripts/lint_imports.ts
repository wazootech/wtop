/**
 * lint_imports.ts — Fails on two kinds of import in src/ and tests/:
 *
 * - A "../" relative import. Internal codebase imports use the "@" import-map alias.
 * - Reading code that can reach an action. Only src/actions/, the `send` and `open` commands, and the web view's send
 *   module may import src/actions/, and only the `open` command may import the terminal launcher in
 *   src/actions/launch/. Only src/cli.ts may import the `send` and `open` commands, and only the `web` command (for
 *   `--send`) may import the web send module, so `ls`, `show`, `watch`, the web server, the live view, and src/core
 *   cannot. The live view opens a session through an interface that src/cli.ts hands it.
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
const WEB_SEND = "src/web/send.ts";
const OPEN = "src/commands/open.ts";
const LAUNCH = "src/actions/launch/";

/** Where an import inside src/ points, as a path from the repository root, or undefined for packages. */
function target(file: string, specifier: string): string | undefined {
  if (specifier.startsWith("@/")) return posix.join("src", specifier.slice(2));
  if (specifier.startsWith(".")) return posix.join(posix.dirname(file), specifier);
  return undefined;
}

function allowed(file: string, to: string): boolean {
  if (to.startsWith(LAUNCH)) return file.startsWith(LAUNCH) || file === OPEN;
  if (to.startsWith("src/actions/")) {
    return file.startsWith("src/actions/") || file === SEND || file === OPEN || file === WEB_SEND;
  }
  if (to === SEND || to === OPEN) return file === "src/cli.ts";
  if (to === WEB_SEND) return file === "src/commands/web.ts";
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
  console.error(
    `\nERROR: Found ${violations} import violation(s). Use the "@" alias, and keep actions in send and open.`,
  );
  process.exitCode = 1;
} else {
  console.log("OK: no relative ../ imports, only send, open, and web send reach src/actions/, only open the launcher");
}
