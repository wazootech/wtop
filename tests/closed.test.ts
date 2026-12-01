// Closed sessions, from made-up transcripts. Never copy real session data into this repository.
import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { mkdtemp, rm, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { interactiveCwd } from "@/claude/closed.ts";
import { parseDuration } from "@/commands/closed.ts";
import { ls } from "@/commands/ls.ts";
import { UsageError } from "@/commands/options.ts";
import { type ClosedSession, createClosedCollector, DEFAULT_SINCE_MS } from "@/core/closed.ts";
import { createFeed, type Update } from "@/core/feed.ts";
import { closedRecord, closedTable } from "@/output/closed.ts";
import { assistant, line, session } from "./records.ts";

const ID = (n: number) => `0000000${n}-aaaa-4bbb-8ccc-dddddddddddd`;
const start = (extra: object = {}) => line({ type: "user", entrypoint: "cli", cwd: "/work/alpha", ...extra });
const secret = "private conversation text";
let dir = "";

beforeEach(async () => {
  dir = await mkdtemp(`${tmpdir()}/wtop-closed-`);
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function write(id: string, lines: string[], project = "alpha") {
  const path = `${dir}/projects/${project}/${id}.jsonl`;
  await Bun.write(path, `${lines.join("\n")}\n`);
  return path;
}

test("keeps only sessions someone started in a terminal", () => {
  const derived = (via: string, id = ID(9)) => line({ type: "derived-from", sessions: [{ id, via }] });
  expect(interactiveCwd([start()], ID(1))).toBe("/work/alpha");
  expect(interactiveCwd([start(), derived("compact", ID(1))], ID(1))).toBe("/work/alpha");
  expect(interactiveCwd(["not json", start()], ID(1))).toBe("/work/alpha");
  expect(interactiveCwd([start({ entrypoint: "sdk-cli" })], ID(1))).toBeUndefined(); // claude -p
  expect(interactiveCwd([start({ entrypoint: "sdk-ts" })], ID(1))).toBeUndefined(); // the Agent SDK
  expect(interactiveCwd([start({ sessionKind: "bg" })], ID(1))).toBeUndefined();
  expect(interactiveCwd([start({ isSidechain: true })], ID(1))).toBeUndefined();
  expect(interactiveCwd([derived("fork"), start()], ID(1))).toBeUndefined();
  expect(interactiveCwd([line({ type: "user", entrypoint: "cli" })], ID(1))).toBeUndefined(); // no folder
  expect(interactiveCwd([line({ type: "user", entrypoint: 7, cwd: ["/x"] })], ID(1))).toBeUndefined();
});

test("lists closed sessions that no listed session owns, newest first", async () => {
  const titled = (title: string, at: string) => [
    start(),
    line({ type: "ai-title", aiTitle: title }),
    assistant(secret, at),
  ];
  await write(ID(1), titled("Older", "2026-01-01T00:00:00Z"));
  await write(ID(2), titled("Newer", "2026-01-02T00:00:00Z"), "beta");
  await write(ID(3), titled("Still open", "2026-01-03T00:00:00Z"));
  await write(ID(4), titled("Continued by a job", "2026-01-03T00:00:00Z"));
  await write(ID(5), [start({ entrypoint: "sdk-cli" })]);
  await write(`${ID(1)}/subagents/agent-a1`, [start()]);
  await write("notes", [start()]);
  const old = await write(ID(6), titled("Too old", "2026-01-01T00:00:00Z"));
  const longAgo = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
  await utimes(old, longAgo, longAgo);

  const collect = createClosedCollector(dir);
  const owners = [session({ key: ID(3) }), session({ key: "job-1", transcriptId: ID(4) })];
  const found = await collect(owners, DEFAULT_SINCE_MS);
  expect(found.map((s) => s.title)).toEqual(["Newer", "Older"]);
  expect(found[0]).toMatchObject({
    key: ID(2),
    folder: "alpha",
    cwd: "/work/alpha",
    resume: `claude --resume ${ID(2)}`,
  });
  expect(found[0]?.resumeIn?.posix).toBe(`cd -- '/work/alpha' && claude --resume ${ID(2)}`);
  expect(found[0]?.resumeIn?.powershell).toBe(`Set-Location -LiteralPath '/work/alpha'; claude --resume ${ID(2)}`);
  expect((await collect(owners, 60 * 24 * 60 * 60 * 1000)).map((s) => s.title)).toContain("Too old");

  await rm(`${dir}/projects/beta`, { recursive: true });
  expect((await collect(owners, DEFAULT_SINCE_MS)).map((s) => s.key)).toEqual([ID(1)]);
});

test("finds nothing, without complaint, when there are no transcripts", async () => {
  const errors = spyOn(console, "error").mockImplementation(() => {});
  try {
    expect(await createClosedCollector(dir)([], DEFAULT_SINCE_MS)).toEqual([]);
    expect(await createClosedCollector(`${dir}/missing`)([], DEFAULT_SINCE_MS)).toEqual([]);
    expect(errors).not.toHaveBeenCalled();
  } finally {
    errors.mockRestore();
  }
});

test("shows no folder commands for a folder that cannot be shown safely", async () => {
  await write(ID(1), [start({ cwd: "/work/a\nrm -rf ~" })]);
  await write(ID(2), [start({ cwd: "/work/\u202eevil" })]);
  const found = await createClosedCollector(dir)([], DEFAULT_SINCE_MS);
  expect(found).toHaveLength(2);
  for (const closed of found) {
    expect(closed.resumeIn).toBeUndefined();
    expect(closed.resume).toBe(`claude --resume ${closed.key}`);
  }
});

const closed = (over: Partial<ClosedSession> = {}): ClosedSession => ({
  key: ID(1),
  title: "Demo\ttitle",
  folder: "alpha",
  cwd: "/work/alpha",
  lastActivity: Date.parse("2026-01-01T00:00:00Z"),
  prs: [],
  resume: `claude --resume ${ID(1)}`,
  lastPrompt: secret,
  lastReply: secret,
  ...over,
});

test("prints closed sessions without conversation text unless asked", () => {
  const record = closedRecord(closed(), false);
  expect(JSON.stringify(record)).not.toContain(secret);
  expect(record).toMatchObject({ v: 1, id: ID(1), lastActivity: "2026-01-01T00:00:00.000Z", resume: closed().resume });
  expect(record).not.toHaveProperty("status");
  expect(closedRecord(closed(), true).messages?.lastReply).toBe(secret);
  const piped = { tty: false, color: false, width: 80, now: 0 };
  expect(closedTable([closed()], piped)).toEqual([`${ID(1)}\t2026-01-01T00:00:00.000Z\talpha\tDemo title`]);
  const tty = { ...piped, tty: true, now: Date.parse("2026-01-03T00:00:00Z") };
  expect(closedTable([closed()], tty)[1]).toBe(`${ID(1)}    2d  alpha   Demo title`);
});

test("reads durations, and rejects ones it does not understand", () => {
  expect(parseDuration("30d")).toBe(DEFAULT_SINCE_MS);
  expect(parseDuration("90m")).toBe(90 * 60 * 1000);
  expect(parseDuration("2w")).toBe(14 * 24 * 60 * 60 * 1000);
  for (const bad of ["", "0d", "30", "1y", "-1d", "1.5h"]) expect(() => parseDuration(bad)).toThrow(UsageError);
});

test("ls --closed prints the closed list, filtered by folder, and checks its options", async () => {
  const write = spyOn(process.stdout, "write").mockImplementation(() => true);
  const seen: number[] = [];
  const environment = {
    interactive: () => false,
    collector: () => async () => [session()],
    arranger: () => async () => ({ custom: false, panels: [] }),
    closedCollector: () => async (_owners: unknown, since: number) => {
      seen.push(since);
      return [closed(), closed({ key: ID(2), folder: "beta" })];
    },
  };
  try {
    await ls(["--closed", "--json", "--folder", "beta", "--since", "2d"], environment);
    const printed = write.mock.calls.map((call) => String(call[0])).join("");
    expect(
      printed
        .trim()
        .split("\n")
        .map((text) => JSON.parse(text).id),
    ).toEqual([ID(2)]);
    expect(seen).toEqual([2 * 24 * 60 * 60 * 1000]);
    for (const args of [
      ["--since", "2d"],
      ["--closed", "--status", "needs"],
      ["--closed", "--since", "soon"],
    ]) {
      expect(ls(args, environment)).rejects.toThrow(UsageError);
    }
  } finally {
    write.mockRestore();
  }
});

test("a feed given a closed collector adds closed sessions to each update", async () => {
  const listed = [session()];
  const feed = createFeed(
    `${dir}/missing`,
    async () => listed,
    undefined,
    async (owners) => {
      expect(owners).toBe(listed);
      return [closed()];
    },
  );
  const errors = spyOn(console, "error").mockImplementation(() => {});
  let stop = () => {};
  const update = await new Promise<Update>((resolve) => (stop = feed.subscribe(resolve)));
  stop();
  errors.mockRestore();
  expect(update).toMatchObject({ sessions: listed, closed: [{ key: ID(1) }] });
});
