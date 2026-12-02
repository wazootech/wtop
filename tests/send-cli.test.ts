// `wtop send` end to end, against a stand-in `claude`. Never copy real session data into this repository.
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { rm } from "node:fs/promises";
import { calls, CLI, createFake, type Fake, fakeEnv, setAgents, writeClosed, wtop } from "./fake-claude.ts";

const ID = (n: number) => `0000000${n}-aaaa-4bbb-8ccc-dddddddddddd`;
// Everything a shell would read: quotes, substitution, backticks, a variable, line breaks, and command separators.
const TRICKY = `it's "quoted" $(touch pwned) \`touch pwned\` $HOME %PATH% & echo hi; | > out\nsecond line`;
let fake: Fake;

beforeAll(async () => {
  fake = await createFake();
}, 60_000);
afterAll(async () => await fake.cleanup());
beforeEach(async () => {
  await rm(`${fake.dir}/projects`, { recursive: true, force: true });
  await rm(`${fake.dir}/calls.jsonl`, { force: true });
  await rm(`${fake.dir}/reply.txt`, { force: true });
  await rm(`${fake.dir}/state`, { recursive: true, force: true });
  await setAgents(fake, []);
});

test("sends to a closed session with the message intact as one argument, in its folder", async () => {
  await writeClosed(fake, ID(1), fake.work);
  const result = wtop(fake, ["send", "00000001", "--yes", TRICKY]);
  expect(result.err).toContain(`claude --resume ${ID(1)} --bg -- `);
  expect(result.code).toBe(0);
  const [call, extra] = await calls(fake);
  expect(call?.args).toEqual(["--resume", ID(1), "--bg", "--", TRICKY]);
  expect(realpathSync(call?.cwd ?? "")).toBe(realpathSync(fake.work));
  expect(extra).toBeUndefined();
});

test("reads the message from stdin with -, and leaves it out of JSON unless --full", async () => {
  await writeClosed(fake, ID(1), fake.work);
  const result = wtop(fake, ["send", ID(1), "-", "--yes", "--json"], "-starts with a dash\r\nline two\r\n");
  expect(result.code).toBe(0);
  expect((await calls(fake))[0]?.args.at(-1)).toBe("-starts with a dash\nline two");
  const record = JSON.parse(result.out);
  expect(record).toMatchObject({ v: 1, id: ID(1), outcome: "sent", exitCode: 0 });
  expect(record.command).toEqual(["claude", "--resume", ID(1), "--bg", "--"]);
  expect(result.out).not.toContain("starts with");
});

test("sends to a finished background session under its own id", async () => {
  const entry = { kind: "background", state: "done", sessionId: ID(2), cwd: fake.work, name: "nightly", startedAt: 1 };
  await setAgents(fake, [entry]);
  expect(wtop(fake, ["send", "nightly", "--yes", "hello"]).code).toBe(0);
  expect((await calls(fake))[0]?.args).toEqual(["--resume", ID(2), "--bg", "--", "hello"]);
});

test("refuses a session Claude Code reports as running", async () => {
  const entry = { kind: "interactive", status: "idle", sessionId: ID(3), cwd: fake.work, startedAt: 1 };
  await setAgents(fake, [entry], [entry]);
  const result = wtop(fake, ["send", ID(3), "--yes", "hello"]);
  expect(result.code).toBe(1);
  expect(result.err).toContain("is running");
  expect(await calls(fake)).toEqual([]);
});

test("refuses a second send to a session it just woke, before Claude Code lists it as running", async () => {
  await writeClosed(fake, ID(1), fake.work);
  expect(wtop(fake, ["send", ID(1), "--yes", "first"]).code).toBe(0);
  const again = wtop(fake, ["send", ID(1), "--yes", "second"]);
  expect(again.code).toBe(1);
  expect(again.err).toContain("moments ago");
  expect((await calls(fake)).map((call) => call.args.at(-1))).toEqual(["first"]);
});

test("refuses an unknown or ambiguous session", async () => {
  await writeClosed(fake, ID(4), fake.work);
  await writeClosed(fake, ID(5), fake.work);
  const ambiguous = wtop(fake, ["send", "0000000", "--yes", "hello"]);
  expect(ambiguous.code).toBe(1);
  expect(ambiguous.err).toContain("more than one");
  expect(wtop(fake, ["send", "ffff", "--yes", "hello"]).err).toContain("no session matches");
  expect(await calls(fake)).toEqual([]);
});

test("--print prints the command and runs nothing", async () => {
  await writeClosed(fake, ID(1), fake.work);
  const posix = wtop(fake, ["send", ID(1), "--print", "--shell", "posix", "it's"]);
  expect(posix.code).toBe(0);
  expect(posix.out).toEndWith(`&& claude --resume ${ID(1)} --bg -- 'it'\\''s'\n`);
  const powershell = wtop(fake, ["send", ID(1), "--print", "--shell", "powershell", "it's"]);
  expect(powershell.out).toStartWith("Set-Location -LiteralPath '");
  expect(powershell.out).toEndWith(`; claude --resume ${ID(1)} --bg -- 'it''s'\n`);
  expect(await calls(fake)).toEqual([]);
});

test("needs --yes without a terminal, and runs nothing", async () => {
  await writeClosed(fake, ID(1), fake.work);
  const result = wtop(fake, ["send", ID(1), "hello"]);
  expect(result.code).toBe(2);
  expect(result.err).toContain("--yes");
  expect(wtop(fake, ["send", ID(1), "--shell", "fish", "--yes", "hello"]).code).toBe(2);
  expect(await calls(fake)).toEqual([]);
});

test("rejects a session whose folder is missing or not a full path", async () => {
  await writeClosed(fake, ID(1), `${fake.work}/gone`);
  await writeClosed(fake, ID(2), "relative/folder");
  for (const id of [ID(1), ID(2)]) {
    const result = wtop(fake, ["send", id, "--yes", "hello"]);
    expect(result.code).toBe(1);
    expect(result.err).toContain("missing or not a directory");
  }
  expect(await calls(fake)).toEqual([]);
});

test("reports plainly, and fails, when Claude Code starts a copy", async () => {
  await writeClosed(fake, ID(1), fake.work);
  const note = `note: session ${ID(1).slice(0, 8)} is already running in the background, so this started a copy as 9abc`;
  await Bun.write(`${fake.dir}/reply.txt`, `backgrounded · 9abc\n${note}\n`);
  const result = wtop(fake, ["send", ID(1), "--yes", "--json", "hello"]);
  expect(result.code).toBe(1);
  expect(JSON.parse(result.out)).toMatchObject({ outcome: "copy" });
  expect(result.err).toContain("started a copy of the session");
});

test("refuses a message too long to pass, plainly, and leaves no claim behind", async () => {
  await writeClosed(fake, ID(1), fake.work);
  const long = wtop(fake, ["send", ID(1), "--yes", "-"], "x".repeat(140_000));
  expect(long.code).toBe(1);
  expect(long.err).toContain("the message is too long");
  expect(long.err).not.toContain("uv_spawn");
  expect(await Bun.file(`${fake.dir}/state/sent/${ID(1)}`).exists()).toBe(false);
  expect(wtop(fake, ["send", ID(1), "--yes", "hi"]).code).toBe(0);
  expect((await calls(fake)).map((call) => call.args.at(-1))).toEqual(["hi"]);
});

test("refuses a finished background session Claude Code still lists, and says claude stop frees it", async () => {
  const entry = { kind: "background", state: "done", id: "7fa04cd4", sessionId: ID(2), cwd: fake.work, startedAt: 1 };
  await setAgents(fake, [entry], [entry]);
  const result = wtop(fake, ["send", ID(2), "--yes", "hello"]);
  expect(result.code).toBe(1);
  expect(result.err).toContain("`claude stop 7fa04cd4` frees it");
  expect(await calls(fake)).toEqual([]);
});

/** Answers the confirmation in a pseudo-terminal, as a person would. */
async function answer(reply: string, meanwhile = async () => {}): Promise<{ code: number; output: string }> {
  let output = "";
  const decoder = new TextDecoder();
  const child = Bun.spawn([process.execPath, CLI, "send", ID(1), "hello"], {
    env: { ...fakeEnv(fake), TERM: "xterm-256color" },
    terminal: { cols: 200, rows: 20, data: (_terminal, data) => void (output += decoder.decode(data)) },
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

test("in a terminal, shows the command and sends only after yes", async () => {
  await writeClosed(fake, ID(1), fake.work);
  const declined = await answer("n");
  expect(declined.code).toBe(1);
  expect(declined.output).toContain(`claude --resume ${ID(1)} --bg -- `);
  expect(await calls(fake)).toEqual([]);
  expect((await answer("y")).code).toBe(0);
  expect((await calls(fake)).map((call) => call.args.at(-1))).toEqual(["hello"]);
}, 60_000);

test("in a terminal, checks again after yes, since the session may have started meanwhile", async () => {
  await writeClosed(fake, ID(1), fake.work);
  const entry = { kind: "interactive", status: "idle", sessionId: ID(1), cwd: fake.work, startedAt: 1 };
  const result = await answer("y", () => setAgents(fake, [entry], [entry]));
  expect(result.code).toBe(1);
  expect(result.output).toContain("is running");
  expect(await calls(fake)).toEqual([]);
}, 60_000);
