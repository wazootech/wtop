/**
 * lint_imports.ts — Fails on these kinds of import in src/ and tests/:
 *
 * - A "../" relative import. Internal codebase imports use the "@" import-map alias.
 * - Reading code that can reach an action. Only src/actions/, the `send` and `open` commands, the live view's sender
 *   (src/commands/live-send.ts), and the web view's send module may import src/actions/, and only the `open` command
 *   may import the terminal launcher in src/actions/launch/. Only src/cli.ts may import the `send` and `open` commands
 *   and the live view's sender, and only the `web` command (for
 *   `--send`) may import the web send module, so `ls`, `show`, `watch`, the web server, the live view, and src/core
 *   cannot. Those two may load them only with import(), so no other command loads action code. The live view opens and
 *   sends to a session through interfaces that src/cli.ts hands it.
 * - In src/, an import() or require() whose module is computed, since it cannot be checked.
 * - In src/, the `tui` package anywhere but src/tui/draw.ts, so a change to its API touches one file.
 *
 * It reads `import`, `export ... from`, `import()`, and `require()` with any quotes, in .ts, .tsx, .mts, .cts, .js, .jsx,
 * .mjs, and .cjs files, and compares paths without regard to case, as Windows and macOS find files.
 *
 * Run with `bun scripts/lint_imports.ts` from the repository root.
 */

import { readdir, readFile } from "node:fs/promises";
import { join, posix } from "node:path";
import process from "node:process";

const ROOTS = ["src", "tests"];
const SOURCE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/i;
// The keyword, then a module name in any quotes. A template with `${` is computed, so it is not a name.
const SPECIFIER = /(\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+)(?:(["'])([^"'\n]*)\2|`([^`$]*)`)/g;
const CALL = /\b(import|require)\s*\(\s*(?!["'][^"']*["']\s*[,)]|`[^`$]*`\s*[,)])/g;
const SEND = "src/commands/send.ts";
const WEB_SEND = "src/web/send.ts";
const OPEN = "src/commands/open.ts";
const LIVE_SEND = "src/commands/live-send.ts";
const LAUNCH = "src/actions/launch/";
const TUI = "src/tui/draw.ts";

/** Where an import inside src/ points, as a lower-case path from the repository root, or undefined for packages. */
function target(file: string, specifier: string): string | undefined {
  let path: string;
  if (specifier.startsWith("@/")) path = posix.join("src", specifier.slice(2));
  else if (specifier.startsWith(".")) path = posix.join(posix.dirname(file), specifier);
  else return undefined;
  // `@/commands/send`, `@/commands/send.js`, and `@/commands/send.ts` are one module, so compare them as `.ts`.
  return path
    .toLowerCase()
    .replace(/\.(m|c)?[jt]sx?$/, "")
    .concat(".ts");
}

/** Whether `file` may import `to` at all. Both are lower case. */
function allowed(file: string, to: string): boolean {
  if (to.startsWith(LAUNCH)) return file.startsWith(LAUNCH) || file === OPEN;
  if (to.startsWith("src/actions/")) {
    return file.startsWith("src/actions/") || file === SEND || file === OPEN || file === WEB_SEND || file === LIVE_SEND;
  }
  if (to === SEND || to === OPEN || to === LIVE_SEND) return file === "src/cli.ts";
  if (to === WEB_SEND) return file === "src/commands/web.ts";
  return true;
}

/** The commands that act load only on demand. */
const mustBeLazy = (to: string) => to === SEND || to === OPEN || to === WEB_SEND || to === LIVE_SEND;

let violations = 0;
const fail = (message: string) => (console.error(message), violations++);

function check(file: string, text: string): void {
  const at = (index: number) => `${file}:${text.slice(0, index).split("\n").length}`;
  const own = file.toLowerCase();
  for (const match of text.matchAll(SPECIFIER)) {
    const [, keyword = ""] = match;
    const specifier = match[3] ?? match[4] ?? "";
    if (specifier.startsWith("../")) fail(`${at(match.index)}: relative import: ${match[0]}`);
    if (!own.startsWith("src/")) continue; // Tests may import anything.
    if ((specifier === "tui" || specifier.startsWith("tui/")) && own !== TUI)
      fail(`${at(match.index)}: only ${TUI} may import tui`);
    const to = target(own, specifier);
    if (!to) continue;
    if (!allowed(own, to)) fail(`${at(match.index)}: reading code must not import ${to}`);
    else if (mustBeLazy(to) && !/^import\s*\(/.test(keyword)) fail(`${at(match.index)}: load ${to} only with import()`);
  }
  if (!own.startsWith("src/")) return;
  for (const match of text.matchAll(CALL)) fail(`${at(match.index)}: a computed ${match[1]}() cannot be checked`);
}

for (const root of ROOTS) {
  for (const entry of await readdir(root, { recursive: true }).catch(() => [])) {
    if (!SOURCE.test(entry)) continue;
    const path = join(root, entry);
    check(path.replaceAll("\\", "/"), await readFile(path, "utf8"));
  }
}

if (violations > 0) {
  console.error(
    `\nERROR: Found ${violations} import violation(s). Use the "@" alias, and keep actions in send and open.`,
  );
  process.exitCode = 1;
} else {
  console.log(
    "OK: no relative ../ imports, only send, open, live send, and web send reach src/actions/, only open the launcher, only draw.ts tui",
  );
}
