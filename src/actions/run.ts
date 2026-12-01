// Runs the planned command. The one place in wtop that starts a process that changes something.
import { stat } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { copyNote } from "@/claude/background.ts";
import type { SendPlan } from "./command.ts";

export type Outcome = "sent" | "copy" | "failed";

export interface RunResult {
  outcome: Outcome;
  exitCode: number;
  /** What Claude Code printed. It reports on the session and does not repeat the message. */
  output: string;
  note?: string;
}

/** The folder comes from Claude Code's files, so it must be an existing directory given as a full path. */
export async function checkFolder(cwd: string): Promise<void> {
  const info = isAbsolute(cwd) ? await stat(cwd).catch(() => undefined) : undefined;
  if (!info?.isDirectory()) throw new Error(`the session's folder is missing or not a directory: ${cwd}`);
}

/**
 * The full path of `claude`, looked up on PATH only, never in the session's folder. A Windows `.cmd` or `.bat` file
 * would run through cmd.exe, which reads `&` and `%` in the message, so it is refused.
 */
export function findClaude(which: (name: string) => string | null = Bun.which): string {
  const path = which("claude");
  if (!path) throw new Error("`claude` is not on your PATH. Install Claude Code first.");
  if (/\.(cmd|bat)$/i.test(path))
    throw new Error(`${path} is a batch file, which wtop does not run. Install claude.exe`);
  return path;
}

export async function run(plan: SendPlan, executable = findClaude()): Promise<RunResult> {
  await checkFolder(plan.cwd);
  // An argument array, never a shell: the id and message reach Claude Code exactly as they are.
  const child = Bun.spawn([executable, ...plan.args], {
    cwd: plan.cwd,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    windowsHide: true,
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  const output = `${stdout}${stderr}`;
  const note = copyNote(output, plan.id);
  return { outcome: note ? "copy" : exitCode !== 0 ? "failed" : "sent", exitCode, output, note };
}
