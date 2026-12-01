// Starts the terminal, and shows what it will run. The one place in wtop that opens a window.
import { rm, writeFile } from "node:fs/promises";
import { quotePosix, quotePowerShell } from "@/core/shell.ts";
import type { Shell } from "@/actions/command.ts";
import type { Launch } from "./terminals.ts";

// Some terminals hand the window over and exit at once; others run until the window closes. A failure shows quickly.
const SETTLE_MS = 1500;
const BARE = /^[\w./\\:+,=@-]+$/;

/**
 * `argv` run from `cwd`, as one line for `shell`. Folders and paths are quoted; the shown text is the exact command.
 * The cmd.exe line is shown as PowerShell passes it unchanged, after `--%`.
 */
export function showIn(cwd: string, argv: string[], shell: Shell, verbatim = false): string {
  const quote = shell === "posix" ? quotePosix : quotePowerShell;
  const word = (text: string) => (BARE.test(text) && text !== "--" ? text : quote(text));
  const [program = "", ...args] = argv;
  if (shell === "posix") return `cd -- ${quote(cwd)} && ${[program, ...args].map(word).join(" ")}`;
  const rest = verbatim ? `--% ${args.join(" ")}` : args.map(word).join(" ");
  return `Set-Location -LiteralPath ${quote(cwd)}; & ${quote(program)} ${rest}`;
}

/** The launch as a line for `shell`. On macOS, also what the script it opens runs. */
export function showLaunch(launch: Launch, shell: Shell): string {
  const line = showIn(launch.cwd, launch.argv, shell, launch.verbatim);
  const script = launch.script?.text.trim().split("\n").at(-1);
  return script ? `${line}\n  # which runs: ${script}` : line;
}

export interface SpawnOptions {
  cwd: string;
  stdio: ["ignore", "ignore", "ignore"];
  detached: boolean;
  windowsVerbatimArguments?: boolean;
}

/** `Bun.spawn`, narrowed to what starting a terminal uses. Tests pass a stand-in to see the options. */
export type Spawn = (argv: string[], options: SpawnOptions) => { exited: Promise<number>; unref: () => void };

export async function startTerminal(launch: Launch, spawn: Spawn = Bun.spawn): Promise<void> {
  // `wx` refuses to follow a link or reuse a file someone else put there.
  if (launch.script) await writeFile(launch.script.path, launch.script.text, { mode: 0o700, flag: "wx" });
  try {
    // An argument array, never a shell. No stdin or output is shared, so the live view keeps its terminal.
    const child = spawn(launch.argv, {
      cwd: launch.cwd,
      stdio: ["ignore", "ignore", "ignore"],
      detached: process.platform !== "win32",
      windowsVerbatimArguments: launch.verbatim,
    });
    const code = await Promise.race([child.exited, Bun.sleep(SETTLE_MS).then(() => undefined)]);
    child.unref();
    if (code) throw new Error(`${launch.name} exited with code ${code}, so the session may not have opened`);
  } catch (error) {
    if (launch.script) await rm(launch.script.path, { force: true });
    throw error;
  }
}
