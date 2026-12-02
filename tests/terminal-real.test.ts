// Opens real terminal windows with an invented command, never `claude`. Off by default because it opens windows; run it
// on a desktop with `WTOP_REAL_TERMINAL=1 bun test tests/terminal-real.test.ts`. Each window closes by itself.
import { afterAll, expect, test } from "bun:test";
import { existsSync, realpathSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { findLauncher } from "@/actions/launch/find.ts";
import { startTerminal } from "@/actions/launch/start.ts";
import { type Command, type Launch, windowsStart } from "@/actions/launch/terminals.ts";

const real = Boolean(process.env.WTOP_REAL_TERMINAL);
const ID = "00000001-aaaa-4bbb-8ccc-dddddddddddd";
// Valid in a folder name everywhere, and read by some shell, by cmd.exe, or by wt.exe.
const TRICKY = `it's & 100% ^ $(touch pwned) \`touch pwned\` ; \u65e5\u672c \u00e9`;
const scratch = await mkdtemp(`${tmpdir()}/wtop-real-`);
// The windows close, and the folder can be deleted, once the recorders exit.
afterAll(async () => {
  for (let tries = 0; ; tries++) {
    const removed = await rm(scratch, { recursive: true, force: true }).then(
      () => true,
      () => tries > 40,
    );
    if (removed) return;
    await Bun.sleep(250);
  }
});

/** A program that writes down its arguments, folder, and whether it has a terminal, then exits. */
async function recorder(out: string): Promise<string> {
  const name = `${out}.record`;
  const source = `import { writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(out)}, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd(), tty: Boolean(process.stdout.isTTY) }));
await Bun.sleep(1500);\n`;
  if (process.platform !== "win32") {
    await Bun.write(name, `#!${process.execPath}\n${source}`);
    Bun.spawnSync(["chmod", "755", name]);
    return name;
  }
  await Bun.write(`${name}.ts`, source);
  const exe = `${name}.exe`.replaceAll("/", "\\");
  const build = Bun.spawnSync([process.execPath, "build", "--compile", `${name}.ts`, "--outfile", exe]);
  if (build.exitCode !== 0) throw new Error(build.stderr.toString());
  return exe;
}

async function opens(launcher: (command: Command, cwd: string) => Launch | undefined): Promise<void> {
  const out = `${scratch}/record-${Date.now()}.json`;
  const folder = `${scratch}/${TRICKY}`;
  await mkdir(folder, { recursive: true });
  const launch = launcher({ program: await recorder(out), args: ["--resume", ID] }, folder);
  if (!launch) throw new Error("no terminal found on this machine");
  await startTerminal(launch);
  for (let waited = 0; !existsSync(out); waited += 100) {
    if (waited > 20_000) throw new Error(`${launch.name} never ran the command`);
    await Bun.sleep(100);
  }
  await Bun.sleep(100);
  const record = JSON.parse(await Bun.file(out).text());
  expect(realpathSync(record.cwd)).toBe(realpathSync(folder));
  expect(record.args).toEqual(["--resume", ID]);
  expect(record.tty).toBe(true); // wtop shares no terminal with it, so it has a window of its own
  expect(existsSync(`${folder}/pwned`)).toBe(false);
}

test.skipIf(!real)(
  "the platform's terminal opens the command in the folder, intact",
  async () => {
    await opens((command, cwd) => findLauncher(command, cwd));
  },
  60_000,
);

test.skipIf(!real || process.platform !== "win32")(
  "so does the cmd.exe start fallback",
  async () => {
    const cmd = `${process.env.SystemRoot ?? "C:\\Windows"}\\System32\\cmd.exe`;
    await opens((command, cwd) => windowsStart(cmd, command, cwd));
  },
  60_000,
);
