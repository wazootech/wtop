// The import check cannot be got around, and no command but send and open loads the code that acts.
import { afterAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";

const scratch = await mkdtemp(`${tmpdir()}/wtop-lint-`);
afterAll(async () => await rm(scratch, { recursive: true, force: true }));

async function lint(files: Record<string, string>) {
  const tree = await mkdtemp(`${scratch}/tree-`);
  for (const [path, text] of Object.entries(files)) await Bun.write(`${tree}/${path}`, text);
  const child = Bun.spawnSync([process.execPath, `${import.meta.dir}/../scripts/lint_imports.ts`], { cwd: tree });
  return { code: child.exitCode, err: child.stderr.toString() };
}

const ACTIONS = { "src/actions/run.ts": "export const run = 1;\n" };

test("catches an action reached through any quotes, require, another case, or another kind of source file", async () => {
  for (const [path, text] of [
    ["src/core/feed.ts", "const m = await import(`@/actions/run.ts`);\n"],
    ["src/core/feed.ts", 'const m = require("@/actions/run.ts");\n'],
    ["src/core/feed.ts", "import { run } from '@/Actions/RUN.ts';\n"],
    ["src/core/feed.ts", 'import {\n  run,\n} from\n  "@/actions/run.ts";\n'],
    ["src/core/feed.ts", 'const m = await import(\n  "@/actions/run.ts"\n);\n'],
    ["src/core/feed.js", 'import { run } from "@/actions/run.ts";\n'],
    ["src/web/view.tsx", 'import { run } from "@/actions/run.ts";\n'],
    ["src/core/feed.mts", 'export * from "@/actions/run.ts";\n'],
    ["src/tui/app.ts", "const m = await import(`@/commands/open.ts`);\n"],
    ["src/commands/ls.ts", 'import { send } from "./Send.ts";\n'],
  ] as const) {
    const result = await lint({ ...ACTIONS, [path]: text });
    expect(result.err).toContain("must not import");
    expect(result.code).toBe(1);
  }
});

test("catches a computed import(), which it cannot check", async () => {
  for (const text of [
    "const m = await import(`@/actions/${name}`);\n",
    "const m = await import(name);\n",
    "const m = require(['@/actions', 'run.ts'].join('/'));\n",
  ]) {
    const result = await lint({ ...ACTIONS, "src/core/feed.ts": text });
    expect(result.err).toContain("cannot be checked");
    expect(result.code).toBe(1);
  }
  expect((await lint({ "src/core/feed.ts": 'type T = typeof import("@/core/x.ts");\n' })).code).toBe(0);
});

test("catches a ../ import in any form, in src and tests", async () => {
  const up = ".."; // written apart, so the check does not flag this file
  for (const [path, text] of [
    ["tests/a.test.ts", `const m = await import("${up}/src/cli.ts");\n`],
    ["src/core/a.ts", `const m = require(\`${up}/cli.ts\`);\n`],
  ] as const) {
    expect((await lint({ [path]: text })).err).toContain("relative import");
  }
});

test("lets cli load send and open, and web load the web send module, only lazily", async () => {
  const lazy = await lint({
    "src/cli.ts": 'const a = () => import("./commands/send.ts");\nconst b = () => import(`./commands/open.ts`);\n',
    "src/commands/web.ts": 'const m = await import("@/web/send.ts");\n',
    "src/commands/live-send.ts": 'import { prepareSend } from "@/actions/prepare.ts";\n',
  });
  expect(lazy).toEqual({ code: 0, err: "" });
  const reading = await lint({ "src/commands/top.ts": 'const s = () => import("./live-send.ts");\n' });
  expect(reading.err).toContain("reading code must not import src/commands/live-send.ts");
  for (const [path, text] of [
    ["src/cli.ts", 'import { send } from "./commands/send.ts";\n'],
    ["src/cli.ts", 'import type { liveOpener } from "./commands/OPEN.ts";\n'],
    ["src/cli.ts", 'const { open } = require("./commands/open.ts");\n'],
    ["src/commands/web.ts", 'import { createSendActions } from "@/web/send.ts";\n'],
    ["src/cli.ts", 'import { liveSender } from "./commands/live-send.ts";\n'],
    ["src/cli.ts", 'import { liveSender } from "./commands/live-send";\n'],
    ["src/cli.ts", 'export { send } from "@/commands/send.js";\n'],
  ] as const) {
    const result = await lint({ [path]: text });
    expect(result.err).toContain("only with import()");
    expect(result.code).toBe(1);
  }
});

test("a command that only reads loads no action code", () => {
  const script = `
    const { main } = await import(${JSON.stringify(`${import.meta.dir}/../src/cli.ts`)});
    await main(["config"]);
    const loaded = Object.keys(require.cache).map((path) => path.replaceAll("\\\\", "/"));
    console.error(JSON.stringify(loaded.filter((path) => /\\/src\\/(actions|commands\\/(send|open|live-send)\\.ts)/.test(path))));
  `;
  const child = Bun.spawnSync([process.execPath, "-e", script], { stdout: "ignore" });
  expect(child.exitCode).toBe(0);
  expect(JSON.parse(child.stderr.toString())).toEqual([]);
});

test("only src/tui/draw.ts imports the tui package", async () => {
  for (const text of ['import { runApp } from "tui";\n', "export * from 'tui/prompt';\n", 'await import("tui");\n']) {
    const result = await lint({ "src/tui/app.ts": text });
    expect(result.err).toContain("only src/tui/draw.ts may import tui");
    expect(result.code).toBe(1);
  }
  expect((await lint({ "src/tui/draw.ts": 'import { runApp } from "tui";\n' })).code).toBe(0);
  expect((await lint({ "tests/tui.test.ts": 'import { runApp } from "tui";\n' })).code).toBe(0);
});

test("an import without .ts, or with .js, is checked as the .ts module", async () => {
  for (const specifier of ["@/commands/live-send", "@/commands/live-send.js", "@/actions/prepare"]) {
    const result = await lint({ "src/tui/x.ts": `import { a } from "${specifier}";\n` });
    expect(result.err).toContain("reading code must not import");
    expect(result.code).toBe(1);
  }
});
