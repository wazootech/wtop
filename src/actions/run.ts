// Runs the planned command. The one place in wtop that starts a process that changes something.
import { stat } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { copyNote } from "@/claude/background.ts";
import type { SendPlan } from "./command.ts";
import type { Ledger } from "./ledger.ts";

export type Outcome = "sent" | "copy" | "failed";

export interface RunResult {
  outcome: Outcome;
  exitCode: number;
  /** What Claude Code printed. It reports on the session and does not repeat the message. */
  output: string;
  note?: string;
}

/** `claude` never started, so nothing was sent. */
export class NotStarted extends Error {}

/** The folder comes from Claude Code's files, so it must be an existing directory given as a full path. */
export async function checkFolder(cwd: string): Promise<void> {
  const info = isAbsolute(cwd) ? await stat(cwd).catch(() => undefined) : undefined;
  if (!info?.isDirectory()) throw new Error(`the session's folder is missing or not a directory: ${cwd}`);
}

/**
 * The full path of `claude`, looked up on PATH only, never in the session's folder. A Windows `.cmd` or `.bat` file
 * would run through cmd.exe, which reads `&` and `%` in the message, so it is refused.
 */
export function findClaude(which = (name: string) => Bun.which(name, { PATH: process.env.PATH })): string {
  const path = which("claude");
  if (!path) throw new Error("`claude` is not on your PATH. Install Claude Code first.");
  if (/\.(cmd|bat)$/i.test(path))
    throw new Error(`${path} is a batch file, which wtop does not run. Install claude.exe`);
  return path;
}

// Windows passes a program one command line of at most 32,767 characters. Linux takes at most 128 KiB per argument.
const WINDOWS_MAX = 32_766;
const ARGUMENT_MAX = 128 * 1024 - 1;

/** Refuses a command the system would not start, before anything is claimed. */
export function checkCommandLine(argv: string[], platform = process.platform): void {
  if (platform === "win32") {
    // At most what the quoting adds: two quotes, and a backslash before each quote or backslash.
    const length = argv.reduce((sum, word) => sum + word.length + 3 + (word.match(/["\\]/g)?.length ?? 0), 0);
    if (length <= WINDOWS_MAX) return;
    throw new NotStarted(`the message is too long for a Windows command line (about 32,000 characters at most)`);
  }
  if (argv.some((word) => Buffer.byteLength(word) > ARGUMENT_MAX)) {
    throw new NotStarted("the message is too long to pass as one argument (128 KiB at most)");
  }
}

export async function run(plan: SendPlan, executable: string): Promise<RunResult> {
  await checkFolder(plan.cwd).catch((error: Error) => Promise.reject(new NotStarted(error.message)));
  checkCommandLine([executable, ...plan.args]);
  let child: Bun.Subprocess<"ignore", "pipe", "pipe">;
  try {
    // An argument array, never a shell: the id and message reach Claude Code exactly as they are.
    child = Bun.spawn([executable, ...plan.args], {
      cwd: plan.cwd,
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
      windowsHide: true,
    });
  } catch (error) {
    const reason = (error as NodeJS.ErrnoException).code ?? "it could not be started";
    throw new NotStarted(`${executable} did not start (${reason}), so nothing was sent`);
  }
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  const output = `${stdout}${stderr}`;
  const note = copyNote(output, plan.id);
  return { outcome: note ? "copy" : exitCode !== 0 ? "failed" : "sent", exitCode, output, note };
}

/** Claims the session, then runs the plan. The claim is given back when `claude` never started. */
export async function runClaimed(plan: SendPlan, executable: string, ledger: Ledger): Promise<RunResult> {
  await ledger.claim(plan.id); // fails if another send claimed the session meanwhile
  try {
    return await run(plan, executable);
  } catch (error) {
    if (error instanceof NotStarted) await ledger.release(plan.id);
    throw error;
  }
}
