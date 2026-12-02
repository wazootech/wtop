// The parts of `wtop send` that need no process, and the check that keeps reading code away from actions.
import { afterEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { defaultShell, display, planSend, withoutMessage } from "@/actions/command.ts";
import { createLedger } from "@/actions/ledger.ts";
import { findClaude } from "@/actions/run.ts";
import { copyNote } from "@/claude/background.ts";

const ID = "00000001-aaaa-4bbb-8ccc-dddddddddddd";
const target = { key: ID, id: ID, cwd: "/work/it's here" };

test("plans one argument per value, with the message after --", () => {
  const plan = planSend(target, "--dangerously-skip-permissions");
  expect(plan.args).toEqual(["--resume", ID, "--bg", "--", "--dangerously-skip-permissions"]);
  expect(withoutMessage(plan)).toEqual(["claude", "--resume", ID, "--bg", "--"]);
  expect(planSend(target, "two\n\tlines").args.at(-1)).toBe("two\n\tlines");
});

test("refuses what it cannot show or resume", () => {
  expect(() => planSend({ ...target, id: "--fork-session" }, "hi")).toThrow("no full session id");
  expect(() => planSend({ ...target, cwd: "/work/\u001b]0;x" }, "hi")).toThrow("folder cannot be shown");
  expect(() => planSend({ ...target, cwd: "" }, "hi")).toThrow("folder cannot be shown");
  expect(() => planSend(target, "  \n")).toThrow("empty");
  for (const bad of ["\u001b[2J", "a\rb", "a\u202eb", "a\u2028b"]) {
    expect(() => planSend(target, bad)).toThrow("cannot be shown");
  }
});

test("shows the command quoted for each shell", () => {
  const plan = planSend(target, `it's $(x) "y"`);
  expect(display(plan, "posix")).toBe(
    `cd -- '/work/it'\\''s here' && claude --resume ${ID} --bg -- 'it'\\''s $(x) "y"'`,
  );
  expect(display(plan, "powershell")).toBe(
    `Set-Location -LiteralPath '/work/it''s here'; claude --resume ${ID} --bg -- 'it''s $(x) "y"'`,
  );
});

test("picks PowerShell on Windows unless a POSIX shell is running", () => {
  expect(defaultShell({}, "win32")).toBe("powershell");
  expect(defaultShell({ MSYSTEM: "MINGW64" }, "win32")).toBe("posix");
  expect(defaultShell({}, "linux")).toBe("posix");
});

test("recognizes a copy by its note or by a different id", () => {
  const woke = "Starting background service…\nnote: woke session 00000001 with its saved options (--model).\n";
  expect(copyNote(`backgrounded · 00000001 · demo\n${woke}`, ID)).toBeUndefined();
  const copy = "note: session 00000001 is already running in the background, so this started a copy as 9abc1234.";
  expect(copyNote(`backgrounded · 9abc1234\r\n${copy}\r\n`, ID)).toBe(copy);
  expect(copyNote("backgrounded · 9abc1234\n", ID)).toBe("it started the session as 9abc1234");
  expect(copyNote("", ID)).toBeUndefined();
});

test("runs claude only by its full path, and never a batch file", () => {
  expect(findClaude(() => "/usr/bin/claude")).toBe("/usr/bin/claude");
  expect(() => findClaude(() => "C:\\npm\\claude.CMD")).toThrow("batch file");
  expect(() => findClaude(() => null)).toThrow("not on your PATH");
});

test("the ledger holds a session it sent to for the cooldown, and refuses a second claim", async () => {
  const dir = await mkdtemp(`${tmpdir()}/wtop-ledger-`);
  try {
    const ledger = createLedger(`${dir}/sent`);
    expect(await ledger.wait(ID)).toBe(0);
    await ledger.claim(ID);
    expect(await ledger.wait(ID.toUpperCase())).toBeGreaterThan(4 * 60_000);
    await expect(ledger.claim(ID)).rejects.toThrow("moments ago");
    const later = createLedger(`${dir}/sent`, 5 * 60_000, () => Date.now() + 6 * 60_000);
    expect(await later.wait(ID)).toBe(0);
    await later.claim(ID); // an expired claim is replaced
    await expect(ledger.wait("../escape")).rejects.toThrow("not a full session id");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

let tree = "";
afterEach(async () => {
  if (tree) await rm(tree, { recursive: true, force: true });
});

async function lintTree(files: Record<string, string>) {
  tree = await mkdtemp(`${tmpdir()}/wtop-lint-`);
  for (const [path, text] of Object.entries(files)) await Bun.write(`${tree}/${path}`, text);
  const script = `${import.meta.dir}/../scripts/lint_imports.ts`;
  const child = Bun.spawnSync([process.execPath, script], { cwd: tree });
  return { code: child.exitCode, err: child.stderr.toString() };
}

test("the import check lets only send reach the actions", async () => {
  const ok = await lintTree({
    "src/actions/run.ts": "export const run = 1;\n",
    "src/commands/send.ts": 'import { run } from "@/actions/run.ts";\n',
    "src/cli.ts": 'import { send } from "./commands/send.ts";\n',
    "tests/a.test.ts": 'import { run } from "@/actions/run.ts";\n',
  });
  expect(ok.code).toBe(0);
});

test("the import check lets the web send module reach the actions, loaded only by the web command", async () => {
  const ok = await lintTree({
    "src/web/send.ts": 'import { run } from "@/actions/run.ts";\n',
    "src/commands/web.ts": 'const m = await import("@/web/send.ts");\n',
    "tests/a.test.ts": 'import { createSendActions } from "@/web/send.ts";\n',
  });
  expect(ok.code).toBe(0);
});

test("the import check fails when reading code imports an action", async () => {
  for (const [path, text] of [
    ["src/commands/ls.ts", 'import { run } from "@/actions/run.ts";\n'],
    ["src/core/feed.ts", 'const m = await import("@/actions/run.ts");\n'],
    ["src/commands/show.ts", 'import { send } from "./send.ts";\n'],
    ["src/web/server.ts", 'export { planSend } from "@/actions/command.ts";\n'],
    ["src/web/server.ts", 'import { createSendActions } from "@/web/send.ts";\n'],
    ["src/web/guard.ts", 'import { run } from "@/actions/run.ts";\n'],
    ["src/commands/watch.ts", 'const m = await import("@/web/send.ts");\n'],
    ["src/web/access.ts", 'import { x } from "./send.ts";\n'],
  ] as const) {
    const result = await lintTree({ [path]: text, "src/actions/run.ts": "" });
    expect(result.code).toBe(1);
    expect(result.err).toContain("must not import");
    await rm(tree, { recursive: true, force: true });
  }
});
