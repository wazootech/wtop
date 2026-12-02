// The parts of `wtop open` that start nothing: the plan, each terminal's arguments, and the command shown. Values come
// from made-up sessions; never copy real session data into this repository.
import { afterAll, expect, test } from "bun:test";
import { existsSync, realpathSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { findLauncher, type Machine } from "@/actions/launch/find.ts";
import { showLaunch, type Spawn, type SpawnOptions, startTerminal } from "@/actions/launch/start.ts";
import { type Launch, macTerminal, parseTemplate } from "@/actions/launch/terminals.ts";
import { planOpen } from "@/actions/open.ts";

const ID = "00000001-aaaa-4bbb-8ccc-dddddddddddd";
const closed = { key: ID, id: ID, cwd: "/work/it's here", kind: "closed" };
const unix = { program: "/usr/bin/claude", args: ["--resume", ID] };
const words = [unix.program, ...unix.args];
const win = { program: "C:\\Users\\demo\\.local\\bin\\claude.exe", args: ["--resume", ID] };
const WT = "C:\\Users\\demo\\AppData\\Local\\Microsoft\\WindowsApps\\wt.exe";
const CMD = "C:\\Windows\\System32\\cmd.exe";

// Folders holding what a shell, cmd.exe, PowerShell, wt.exe, or a replacement pattern would read.
const TRICKY = [
  "/work/two words",
  `/work/it's "quoted"`,
  "/work/a & b | c > d",
  "/work/100% %PATH% !x!",
  "/work/^caret^",
  "/work/$(touch pwned) `touch pwned` $HOME",
  "/work/a; rm -rf ~",
  "/work/\u65e5\u672c caf\u00e9 \u{1f600}",
  "/work/$& $' $1 {command}",
  "C:\\Users\\a & b\\100% ^x; $(y)",
];

function machine(platform: NodeJS.Platform, found: Record<string, string> = {}, env = {}, exists = true): Machine {
  return { platform, env, which: (name) => found[name] ?? null, exists: () => exists, tmp: () => "/tmp" };
}

const launch = (cwd: string, on: Machine, chosen?: string) =>
  findLauncher(on.platform === "win32" ? win : unix, cwd, chosen, on) as Launch;

test("plans claude attach for a background session and claude --resume for a closed one", () => {
  expect(planOpen(closed)).toEqual({ cwd: closed.cwd, args: ["--resume", ID] });
  const background = { ...closed, kind: "background", job: "7fa04cd4" };
  expect(planOpen(background).args).toEqual(["attach", "7fa04cd4"]);
  for (const job of [undefined, "-x", "a b", "a;b", "7fa\u001b"]) {
    expect(() => planOpen({ ...background, job })).toThrow("no background id");
  }
  expect(() => planOpen({ ...closed, id: "--fork-session" })).toThrow("no full session id");
});

test("refuses a running session, says where it is, and refuses folders it cannot show", () => {
  const running = { ...closed, key: `\u001b[2J${ID}`, kind: "interactive" };
  expect(() => planOpen(running)).toThrow(/already running \(interactive\) in \/work\/it's here.*second copy/);
  expect(() => planOpen(running)).not.toThrow("\u001b");
  for (const cwd of ["", "/work/\u001b]0;x", "/work/a\u202eb", "/work/a\rb", "/work/a\u2028b"]) {
    expect(() => planOpen({ ...closed, cwd })).toThrow("cannot be shown safely");
  }
});

test("Windows Terminal and cmd.exe get the folder as the working directory, never in a command line", () => {
  for (const cwd of TRICKY) {
    const wt = launch(cwd, machine("win32", { wt: WT }));
    expect(wt.argv).toEqual([WT, "-w", "new", "-d", ".", "--", win.program, "--resume", ID]);
    expect({ cwd: wt.cwd, verbatim: wt.verbatim }).toEqual({ cwd, verbatim: undefined });
    const start = launch(cwd, machine("win32", {}, { SystemRoot: "C:\\Windows" }));
    expect(start.argv).toEqual([CMD, "/d", "/v:off", "/c", "start", '"wtop"', `"${win.program}"`, "--resume", ID]);
    expect({ cwd: start.cwd, verbatim: start.verbatim }).toEqual({ cwd, verbatim: true });
  }
  expect(findLauncher(win, "C:\\w", undefined, machine("win32", {}, {}, false))).toBeUndefined();
});

test("Windows refuses what wt.exe or cmd.exe would read", () => {
  const none = machine("win32");
  expect(() => findLauncher(win, "\\\\server\\share", undefined, none)).toThrow("network folder");
  for (const program of ["C:\\100%\\claude.exe", 'C:\\a"b\\claude.exe', "C:\\a!b\\claude.exe"]) {
    expect(() => findLauncher({ ...win, program }, "C:\\w", undefined, none)).toThrow("cmd.exe would read");
  }
  const semicolon = { ...win, program: "C:\\a;b\\claude.exe" };
  expect(() => findLauncher(semicolon, "C:\\w", undefined, machine("win32", { wt: WT }))).toThrow("would split");
});

test("macOS opens a script that changes to the folder and runs the command, quoted for /bin/sh", () => {
  const mac = launch("/work/it's here", machine("darwin"));
  expect(mac.argv.slice(0, 3)).toEqual(["/usr/bin/open", "-a", "Terminal"]);
  expect(mac.argv[3]).toMatch(/^\/tmp\/wtop-open-[0-9a-f-]{36}\.command$/);
  expect(mac.script?.text).toBe(
    `#!/bin/sh\nrm -f -- "$0"\ncd -- '/work/it'\\''s here' && exec '/usr/bin/claude' '--resume' '${ID}'\n`,
  );
  for (const cwd of TRICKY) expect(launch(cwd, machine("darwin")).argv.join("\n")).not.toContain(cwd);
  expect(findLauncher(unix, "/w", undefined, machine("darwin", {}, {}, false))).toBeUndefined();
});

test("Linux tries $TERMINAL, then x-terminal-emulator, gnome-terminal, konsole, and xterm", () => {
  const x = { DISPLAY: ":0" };
  const found = { kitty: "/b/kitty", "x-terminal-emulator": "/b/x-terminal-emulator", konsole: "/b/konsole" };
  expect(launch("/w", machine("linux", found, { ...x, TERMINAL: "kitty" })).argv).toEqual(["/b/kitty", "-e", ...words]);
  expect(launch("/w", machine("linux", found, x)).argv[0]).toBe("/b/x-terminal-emulator");
  const gnome = launch("/w a", machine("linux", { "gnome-terminal": "/b/gnome-terminal" }, x));
  expect(gnome.argv).toEqual(["/b/gnome-terminal", "--working-directory=/w a", "--", ...words]);
  const konsole = launch("/w a", machine("linux", { konsole: "/b/konsole" }, x));
  expect(konsole.argv).toEqual(["/b/konsole", "--workdir", "/w a", "-e", ...words]);
  expect(launch("/w", machine("linux", { xterm: "/b/xterm" }, { WAYLAND_DISPLAY: "w" })).argv[1]).toBe("-e");
  expect(findLauncher(unix, "/w", undefined, machine("linux", found))).toBeUndefined(); // no graphical session
  expect(findLauncher(unix, "/w", undefined, machine("linux", {}, x))).toBeUndefined();
});

test("Linux passes the folder as exactly one argument, or not at all", () => {
  const x = { DISPLAY: ":0" };
  for (const cwd of TRICKY) {
    for (const name of ["gnome-terminal", "konsole", "xterm", "x-terminal-emulator"]) {
      const { argv, cwd: from } = launch(cwd, machine("linux", { [name]: `/b/${name}` }, x));
      expect(from).toBe(cwd);
      expect(argv.filter((word) => word.includes(cwd)).length).toBe(
        ["gnome-terminal", "konsole"].includes(name) ? 1 : 0,
      );
    }
  }
  const spaced = { ...unix, program: "/home/a b/claude" };
  const xte = machine("linux", { "x-terminal-emulator": "/b/x-terminal-emulator" }, x);
  expect(() => findLauncher(spaced, "/w", undefined, xte)).toThrow("Set WTOP_TERMINAL");
  expect(findLauncher(spaced, "/w", undefined, machine("linux", { xterm: "/b/xterm" }, x))?.argv[2]).toBe(
    "/home/a b/claude",
  );
});

test("a chosen terminal is an argument template, never a shell command", () => {
  expect(parseTemplate(' ["my term", "{command}"] ')).toEqual(["my term", "{command}"]);
  expect(parseTemplate("alacritty  -e")).toEqual(["alacritty", "-e"]);
  for (const bad of ["", "[]", '["a", 1]', '["a"', '[""]']) expect(() => parseTemplate(bad)).toThrow("must be words");
  const on = machine("linux", { alacritty: "/b/alacritty", "wt.exe": WT, "C:\\x\\run.bat": "C:\\x\\run.bat" });
  for (const cwd of TRICKY) {
    const argv = launch(cwd, on, '["alacritty", "--dir={cwd}", "{command}", "--last"]').argv;
    expect(argv).toEqual(["/b/alacritty", `--dir=${cwd}`, ...words, "--last"]);
  }
  expect(launch("/w", on, "alacritty --hold").argv).toEqual(["/b/alacritty", "--hold", ...words]);
  expect(() => launch("/a;b", on, "wt.exe -d {cwd}")).toThrow("reads ;");
  expect(() => launch("/w", on, "kitty")).toThrow("not on your PATH");
  const windows = machine("win32", { cmd: CMD, "C:\\x\\run.bat": "C:\\x\\run.bat" });
  for (const chosen of ["cmd /c", "C:\\x\\run.bat"])
    expect(() => launch("C:\\w", windows, chosen)).toThrow("does not start");
});

test("refuses {cwd} after a shell or interpreter, which would read the folder as code", () => {
  const found = {
    pwsh: "C:\\Program Files\\PowerShell\\7\\pwsh.EXE",
    bash: "/bin/bash",
    kitty: "/b/kitty",
    "python3.12": "/usr/bin/python3.12",
    wsl: "C:\\Windows\\System32\\wsl.exe",
  };
  const on = machine("linux", found);
  for (const chosen of [
    '["pwsh", "-NoExit", "-Command", "cd {cwd}"]',
    '["bash", "-c", "cd {cwd}; exec \\"$0\\""]',
    '["kitty", "bash", "-c", "cd {cwd}"]',
    '["kitty", "/usr/bin/env", "SH", "-c", "cd {cwd}"]',
    "python3.12 {cwd}",
    "wsl cd {cwd}",
  ]) {
    expect(() => launch("/w/$(touch pwned)", on, chosen)).toThrow("would read the folder in {cwd} as code");
  }
  expect(launch("/w", on, '["kitty", "--directory", "{cwd}", "bash"]').argv.slice(0, 4)).toEqual([
    "/b/kitty",
    "--directory",
    "/w",
    "bash",
  ]);
  expect(launch("/w", on, "bash -l").argv).toEqual(["/bin/bash", "-l", ...words]); // no folder in it, nothing to read
});

/** A stand-in for Bun.spawn that records what it was asked to start. */
function recorder(code = 0) {
  const started: { argv: string[]; options: SpawnOptions }[] = [];
  const spawn: Spawn = (argv, options) => {
    started.push({ argv, options });
    return { exited: Promise.resolve(code), unref: () => {} };
  };
  return { started, spawn };
}

test("passes cmd.exe its line verbatim, and every other terminal its arguments quoted as usual", async () => {
  const { started, spawn } = recorder();
  await startTerminal(launch("C:\\w", machine("win32", {}, { SystemRoot: "C:\\Windows" })), spawn);
  await startTerminal(launch("C:\\w", machine("win32", { wt: WT })), spawn);
  expect(started.map(({ options }) => options.windowsVerbatimArguments)).toEqual([true, undefined]);
  expect(started[0]?.options).toMatchObject({ cwd: "C:\\w", stdio: ["ignore", "ignore", "ignore"] });
});

test("never writes the macOS script over a file that is already there", async () => {
  const path = `${scratch}/taken.command`;
  await writeFile(path, "someone else's\n");
  const { started, spawn } = recorder();
  await expect(startTerminal(macTerminal(unix, "/w", path), spawn)).rejects.toThrow("EEXIST");
  expect(await readFile(path, "utf8")).toBe("someone else's\n");
  expect(started).toEqual([]);
});

test("shows the exact command for each shell", () => {
  const wt = launch("C:\\it's", machine("win32", { wt: WT }));
  expect(showLaunch(wt, "powershell")).toBe(
    `Set-Location -LiteralPath 'C:\\it''s'; & '${WT}' -w new -d . '--' ${win.program} --resume ${ID}`,
  );
  const start = launch("C:\\w", machine("win32", {}, { SystemRoot: "C:\\Windows" }));
  expect(showLaunch(start, "powershell")).toEndWith(
    `& '${CMD}' --% /d /v:off /c start "wtop" "${win.program}" --resume ${ID}`,
  );
  const mac = macTerminal(unix, "/w x", "/tmp/s.command");
  expect(showLaunch(mac, "posix")).toBe(
    `cd -- '/w x' && /usr/bin/open -a Terminal /tmp/s.command\n  # which runs: cd -- '/w x' && exec '/usr/bin/claude' '--resume' '${ID}'`,
  );
});

const scratch = await mkdtemp(`${tmpdir()}/wtop-open-`);
afterAll(async () => await rm(scratch, { recursive: true, force: true }));

test.skipIf(process.platform === "win32")("the macOS script runs the command intact in any folder", async () => {
  const out = `${scratch}/out.txt`;
  const recorder = `${scratch}/record`;
  await Bun.write(recorder, `#!/bin/sh\n{ pwd; printf '%s\\n' "$@"; } > '${out}'\n`);
  await chmod(recorder, 0o755);
  for (const [i, name] of TRICKY.map((cwd) => cwd.replace("/work/", "")).entries()) {
    const cwd = `${scratch}/${name}`;
    await mkdir(cwd, { recursive: true });
    const { script } = macTerminal({ program: recorder, args: ["--resume", ID] }, cwd, `${scratch}/${i}.command`);
    await Bun.write(script?.path ?? "", script?.text ?? "");
    expect(Bun.spawnSync(["/bin/sh", script?.path ?? ""]).exitCode).toBe(0);
    const [where, ...args] = (await readFile(out, "utf8")).trimEnd().split("\n");
    expect(realpathSync(where ?? "")).toBe(realpathSync(cwd));
    expect(args).toEqual(["--resume", ID]);
    expect(existsSync(script?.path ?? "")).toBe(false); // it deletes itself
    expect(existsSync(`${cwd}/pwned`) || existsSync("pwned")).toBe(false);
  }
});

async function lint(files: Record<string, string>) {
  const tree = await mkdtemp(`${scratch}/lint-`);
  for (const [path, text] of Object.entries(files)) await Bun.write(`${tree}/${path}`, text);
  const child = Bun.spawnSync([process.execPath, `${import.meta.dir}/../scripts/lint_imports.ts`], { cwd: tree });
  return { code: child.exitCode, err: child.stderr.toString() };
}

const LAUNCHER = { "src/actions/launch/start.ts": "export const start = 1;\n" };

test("the import check lets only open reach the launcher, and only cli reach open", async () => {
  const ok = await lint({
    ...LAUNCHER,
    "src/actions/launch/find.ts": 'import { start } from "./start.ts";\n',
    "src/commands/open.ts":
      'import { start } from "@/actions/launch/start.ts";\nimport type { Opener } from "@/tui/open.ts";\n',
    "src/cli.ts": 'const open = async () => (await import("./commands/open.ts")).open;\n',
    "tests/a.test.ts": 'import { start } from "@/actions/launch/start.ts";\n',
  });
  expect(ok).toEqual({ code: 0, err: "" });
  for (const [path, text] of [
    ["src/commands/send.ts", 'import { start } from "@/actions/launch/start.ts";\n'],
    ["src/actions/run.ts", 'import { start } from "./launch/start.ts";\n'],
    ["src/tui/app.ts", 'import { liveOpener } from "@/commands/open.ts";\n'],
    ["src/tui/open.ts", 'const m = await import("@/actions/launch/start.ts");\n'],
    ["src/commands/top.ts", 'import { liveOpener } from "./open.ts";\n'],
    ["src/core/feed.ts", 'export { planOpen } from "@/actions/open.ts";\n'],
  ] as const) {
    const result = await lint({ ...LAUNCHER, [path]: text });
    expect(result.code).toBe(1);
    expect(result.err).toContain("must not import");
  }
});
