// `wtop open` end to end, against a stand-in `claude` that also plays the terminal (through WTOP_TERMINAL), so no
// window opens. Never copy real session data into this repository.
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { existsSync, realpathSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { liveOpener } from "@/commands/open.ts";
import { createClosedCollector } from "@/core/closed.ts";
import { calls, CLI, createFake, type Fake, fakeEnv, setAgents, writeClosed, wtop as run } from "./fake-claude.ts";

const ID = (n: number) => `0000000${n}-aaaa-4bbb-8ccc-dddddddddddd`;
// The terminal records its arguments and folder. `{cwd}` puts the folder in an argument too, to show it stays one.
const TERMINAL = JSON.stringify(["claude", "term", "{cwd}", "{command}"]);
// Valid in a folder name on Windows and Linux, and read by some shell or by cmd.exe.
const TRICKY = `it's & 100% ^ $(touch pwned) \`touch pwned\` ; $HOME %PATH% 日本 é`;
let fake: Fake;
let folder = "";

beforeAll(async () => {
  fake = await createFake();
  folder = `${fake.work}/${TRICKY}`;
  await mkdir(folder);
}, 60_000);
afterAll(async () => await fake.cleanup());
beforeEach(async () => {
  await rm(`${fake.dir}/projects`, { recursive: true, force: true });
  await rm(`${fake.dir}/calls.jsonl`, { force: true });
  await rm(`${fake.dir}/state`, { recursive: true, force: true });
  await setAgents(fake, []);
});

function env(extra: Record<string, string | undefined>): Record<string, string> {
  const all: Record<string, string | undefined> = { ...fakeEnv(fake), WTOP_TERMINAL: TERMINAL, ...extra };
  return Object.fromEntries(Object.entries(all).filter((entry): entry is [string, string] => entry[1] !== undefined));
}

function wtop(args: string[], extra: Record<string, string | undefined> = {}) {
  const child = Bun.spawnSync([process.execPath, CLI, "open", ...args], { env: env(extra), stdin: "ignore" });
  return { code: child.exitCode, out: child.stdout.toString(), err: child.stderr.toString() };
}

const same = (a = "", b = "") => expect(realpathSync(a)).toBe(realpathSync(b));

test("opens a closed session with claude --resume in a new terminal, in its folder, with values intact", async () => {
  await writeClosed(fake, ID(1), folder);
  const result = wtop(["00000001", "--yes"]);
  expect(result.err).toContain("wtop will open a new terminal with:");
  expect(result.code).toBe(0);
  const [call, extra] = await calls(fake);
  expect(call?.args[0]).toBe("term");
  same(call?.args[1], folder);
  expect(call?.args.slice(3)).toEqual(["--resume", ID(1)]);
  same(call?.cwd, folder);
  expect(extra).toBeUndefined();
  expect(existsSync(`${folder}/pwned`) || existsSync(`${fake.work}/pwned`)).toBe(false);
});

test("opens a background session with claude attach and its short id", async () => {
  const entry = { kind: "background", state: "done", id: "7fa04cd4", sessionId: ID(2), cwd: fake.work, startedAt: 1 };
  await setAgents(fake, [{ ...entry, name: "nightly" }]);
  expect(wtop(["nightly", "--yes"]).code).toBe(0);
  expect((await calls(fake))[0]?.args.slice(3)).toEqual(["attach", "7fa04cd4"]);
});

test("refuses a session running in a terminal already, and says where it is", async () => {
  const entry = { kind: "interactive", status: "idle", sessionId: ID(3), cwd: fake.work, startedAt: 1 };
  await setAgents(fake, [entry], [entry]);
  const result = wtop([ID(3), "--yes"]);
  expect(result.code).toBe(1);
  expect(result.err).toContain(`already running (interactive) in ${fake.work}`);
  // A closed transcript that a session has just picked up again is refused too.
  await writeClosed(fake, ID(4), fake.work);
  await setAgents(fake, [], [{ ...entry, sessionId: ID(4) }]);
  expect(wtop([ID(4), "--yes"]).err).toContain("already running in");
  expect(await calls(fake)).toEqual([]);
});

test("refuses unknown and ambiguous sessions, missing folders, and folders it cannot show", async () => {
  await writeClosed(fake, ID(5), fake.work);
  await writeClosed(fake, ID(6), `${fake.work}/gone`);
  await writeClosed(fake, ID(7), `${fake.work}/a‮b`);
  expect(wtop(["0000000", "--yes"]).err).toContain("more than one");
  expect(wtop(["ffff", "--yes"]).err).toContain("no session matches");
  expect(wtop([ID(6), "--yes"]).err).toContain("missing or not a directory");
  expect(wtop([ID(7), "--yes"]).err).toContain("cannot be shown safely");
  expect(await calls(fake)).toEqual([]);
});

test("--print prints the command and runs nothing; without a terminal it needs --yes", async () => {
  await writeClosed(fake, ID(1), folder);
  const printed = wtop([ID(1), "--print", "--shell", "posix"]);
  expect(printed.code).toBe(0);
  expect(printed.out).toStartWith("cd -- '");
  expect(printed.out).toContain(` term '`);
  expect(printed.out).toEndWith(` --resume ${ID(1)}\n`);
  expect(wtop([ID(1), "--print", "--shell", "powershell"]).out).toStartWith("Set-Location -LiteralPath '");
  const unasked = wtop([ID(1)]);
  expect(unasked.code).toBe(2);
  expect(unasked.err).toContain("--yes");
  expect(wtop([ID(1), "--shell", "fish", "--yes"]).code).toBe(2);
  expect(wtop([ID(1), "extra", "--yes"]).code).toBe(2);
  expect(await calls(fake)).toEqual([]);
});

test("reports a terminal that is missing or fails", async () => {
  await writeClosed(fake, ID(1), fake.work);
  expect(wtop([ID(1), "--yes", "--terminal", "no-such-terminal-here"]).err).toContain("not on your PATH");
  const failing = JSON.stringify([process.execPath, "-e", "process.exit(3)"]);
  const failed = wtop([ID(1), "--yes"], { WTOP_TERMINAL: failing });
  expect(failed.code).toBe(1);
  expect(failed.err).toContain("exited with code 3");
  expect(wtop([ID(1), "--yes"]).code).toBe(0); // the failed open gave its claim back
});

test("a closed session wtop just sent to or opened waits, either way round, and says why", async () => {
  await writeClosed(fake, ID(1), fake.work);
  expect(run(fake, ["send", ID(1), "--yes", "hi"]).code).toBe(0);
  const open = wtop([ID(1), "--yes"]);
  expect(open.code).toBe(1);
  expect(open.err).toContain("sent to or opened session 00000001 moments ago");
  await rm(`${fake.dir}/state`, { recursive: true, force: true });
  expect(wtop([ID(1), "--yes"]).code).toBe(0);
  const send = run(fake, ["send", ID(1), "--yes", "hi"]);
  expect(send.code).toBe(1);
  expect(send.err).toContain("Try again in 5 min");
  expect((await calls(fake)).map((call) => call.args.at(-1))).toEqual(["hi", ID(1)]);
});

test("the live view's o checks again, just before opening, that the session has not started", async () => {
  await writeClosed(fake, ID(1), fake.work);
  const saved = { ...process.env };
  // The terminal by its full path: Bun.which reads the PATH this process started with, not the one set here.
  const terminal = `${fake.dir}/bin/claude${process.platform === "win32" ? ".exe" : ""}`;
  Object.assign(process.env, env({ WTOP_TERMINAL: JSON.stringify([terminal, "term", "{cwd}", "{command}"]) }));
  try {
    let active: { sessionId: string; cwd: string; startedAt: number; kind: string }[] = [];
    const prepared = await liveOpener({
      collect: async () => [],
      collectClosed: createClosedCollector(fake.dir),
      listActive: async () => active,
    }).prepare(ID(1));
    active = [{ sessionId: ID(1), cwd: fake.work, startedAt: 1, kind: "interactive" }];
    await expect(prepared.open()).rejects.toThrow("already running");
    expect(await calls(fake)).toEqual([]);
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
  }
});

test.skipIf(process.platform === "win32")("without a terminal, prints the command to run and fails", async () => {
  await writeClosed(fake, ID(1), fake.work);
  const result = wtop([ID(1), "--yes"], { WTOP_TERMINAL: undefined, DISPLAY: undefined, WAYLAND_DISPLAY: undefined });
  expect(result.code).toBe(1);
  expect(result.out).toEndWith(`&& claude --resume ${ID(1)}\n`);
  expect(result.err).toContain("found no terminal");
});

test("in a terminal, shows the command and opens only after yes", async () => {
  await writeClosed(fake, ID(1), fake.work);
  const declined = await answer("n");
  expect(declined.code).toBe(1);
  expect(declined.output).toContain(`--resume ${ID(1)}`);
  expect(await calls(fake)).toEqual([]);
  expect((await answer("y")).code).toBe(0);
  expect((await calls(fake)).map((call) => call.args.slice(3))).toEqual([["--resume", ID(1)]]);
}, 60_000);

test("in a terminal, checks again after yes, since the session may have started meanwhile", async () => {
  await writeClosed(fake, ID(1), fake.work);
  const entry = { kind: "interactive", status: "idle", sessionId: ID(1), cwd: fake.work, startedAt: 1 };
  const result = await answer("y", () => setAgents(fake, [entry], [entry]));
  expect(result.code).toBe(1);
  expect(result.output).toContain("already running");
  expect(await calls(fake)).toEqual([]);
}, 60_000);

/** Answers the confirmation in a pseudo-terminal, as a person would. */
async function answer(reply: string, meanwhile = async () => {}): Promise<{ code: number; output: string }> {
  let output = "";
  const decoder = new TextDecoder();
  const child = Bun.spawn([process.execPath, CLI, "open", ID(1)], {
    env: env({ TERM: "xterm-256color" }),
    terminal: { cols: 300, rows: 20, data: (_terminal, data) => void (output += decoder.decode(data)) },
  });
  try {
    for (let waited = 0; !output.includes("[y/N]"); waited += 20) {
      if (waited > 15_000) throw new Error(`never asked: ${JSON.stringify(output.slice(-400))}`);
      await Bun.sleep(20);
    }
    await meanwhile();
    child.terminal?.write(`${reply}\r`);
    return { code: await child.exited, output };
  } finally {
    child.kill();
    child.terminal?.close();
  }
}
