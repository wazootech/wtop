// A stand-in `claude` on PATH, so `wtop send` can be tested without starting anything. It answers `claude agents` from
// made-up files and records every other call. Never copy real session data into this repository.
import { chmod, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter } from "node:path";
import { line } from "./records.ts";

const SOURCE = `
import { appendFile } from "node:fs/promises";
import { dirname } from "node:path";
// Without FAKE_CLAUDE_DIR (the web tests spawn it from their own process), the folder that holds bin/claude.
const self = process.platform === "win32" ? process.execPath : (process.argv[1] ?? "");
const dir = process.env.FAKE_CLAUDE_DIR ?? dirname(dirname(self));
const args = process.argv.slice(2);
if (args[0] === "agents") {
  process.stdout.write(await Bun.file(dir + (args.includes("--all") ? "/all.json" : "/active.json")).text());
} else {
  await appendFile(dir + "/calls.jsonl", JSON.stringify({ args, cwd: process.cwd() }) + "\\n");
  const reply = Bun.file(dir + "/reply.txt");
  process.stdout.write((await reply.exists()) ? await reply.text() : "backgrounded · " + args[1]?.slice(0, 8) + "\\n");
}
`;

export interface Fake {
  /** Holds the fixtures, the recorded calls, and a CLAUDE_CONFIG_DIR. */
  dir: string;
  /** An existing folder for sessions to run in. */
  work: string;
  cleanup: () => Promise<void>;
}

/** On Windows a program must be an `.exe` (wtop refuses batch files), so the fake is compiled there. */
export async function createFake(): Promise<Fake> {
  const dir = await mkdtemp(`${tmpdir()}/wtop-send-`);
  const work = `${dir}/work`;
  await mkdir(`${dir}/bin`, { recursive: true });
  await mkdir(work);
  await Bun.write(`${dir}/fake.ts`, SOURCE);
  if (process.platform === "win32") {
    const build = ["build", "--compile", `${dir}/fake.ts`, "--outfile", `${dir}/bin/claude.exe`];
    const child = Bun.spawnSync([process.execPath, ...build]);
    if (child.exitCode !== 0) throw new Error(child.stderr.toString());
  } else {
    await Bun.write(`${dir}/bin/claude`, `#!${process.execPath}\n${SOURCE}`);
    await chmod(`${dir}/bin/claude`, 0o755);
  }
  const fake = { dir, work, cleanup: () => rm(dir, { recursive: true, force: true }) };
  await setAgents(fake, []);
  return fake;
}

export async function setAgents(fake: Fake, all: object[], active: object[] = []): Promise<void> {
  await Bun.write(`${fake.dir}/all.json`, JSON.stringify(all));
  await Bun.write(`${fake.dir}/active.json`, JSON.stringify(active));
}

/** A transcript of a closed interactive session that started in `cwd`. */
export async function writeClosed(fake: Fake, id: string, cwd: string): Promise<void> {
  await Bun.write(`${fake.dir}/projects/demo/${id}.jsonl`, `${line({ type: "user", entrypoint: "cli", cwd })}\n`);
}

export async function calls(fake: Fake): Promise<{ args: string[]; cwd: string }[]> {
  const file = Bun.file(`${fake.dir}/calls.jsonl`);
  if (!(await file.exists())) return [];
  return (await file.text())
    .trim()
    .split("\n")
    .map((text) => JSON.parse(text));
}

/** The environment with the fake first on PATH and Claude Code's files in the fake's folder. */
export function fakeEnv(fake: Fake): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) if (value && key.toUpperCase() !== "PATH") env[key] = value;
  env.PATH = `${fake.dir}/bin${delimiter}${process.env.PATH ?? process.env.Path ?? ""}`;
  env.CLAUDE_CONFIG_DIR = fake.dir;
  env.FAKE_CLAUDE_DIR = fake.dir;
  env.WTOP_STATE_DIR = `${fake.dir}/state`; // never the real ~/.local/state
  return env;
}

export const CLI = `${import.meta.dir}/../src/cli.ts`;

export function wtop(fake: Fake, args: string[], stdin?: string) {
  const env = fakeEnv(fake);
  const child = Bun.spawnSync([process.execPath, CLI, ...args], {
    env,
    stdin: stdin === undefined ? "ignore" : Buffer.from(stdin),
  });
  return { code: child.exitCode, out: child.stdout.toString(), err: child.stderr.toString() };
}
