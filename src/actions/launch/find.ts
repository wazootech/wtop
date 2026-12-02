// Picks the terminal that opens the session: the one you named, or the platform's usual one.
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import {
  type Command,
  fromTemplate,
  type Launch,
  linuxTerminal,
  macTerminal,
  parseTemplate,
  windowsStart,
  windowsTerminal,
} from "./terminals.ts";

/** What wtop looks at to choose. Tests pass a made-up machine. */
export interface Machine {
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  /** The full path of a program on PATH. Never looks in the session's folder. */
  which: (name: string) => string | null;
  exists: (path: string) => boolean;
  tmp: () => string;
}

export const thisMachine = (): Machine => ({
  platform: process.platform,
  env: process.env,
  which: (name) => Bun.which(name),
  exists: existsSync,
  tmp: tmpdir,
});

const LINUX = ["x-terminal-emulator", "gnome-terminal", "konsole", "xterm"];
// cmd.exe, or a batch file that runs through it, would read `&` and `%` in the folder.
const CMD = /(^|[\\/])cmd(\.exe)?$|\.(bat|cmd)$/i;

function named(text: string, command: Command, cwd: string, machine: Machine): Launch {
  const template = parseTemplate(text);
  const path = machine.which(template[0] ?? "");
  if (!path) throw new Error(`the terminal "${template[0]}" (from --terminal or WTOP_TERMINAL) is not on your PATH`);
  if (machine.platform === "win32" && CMD.test(path)) throw new Error(`wtop does not start ${path} as a terminal`);
  return fromTemplate(template, path, command, cwd);
}

/**
 * The launch for `command` in `cwd`, or undefined when no terminal is found. `chosen` is `--terminal` or
 * `WTOP_TERMINAL`, which wins when set.
 */
export function findLauncher(command: Command, cwd: string, chosen?: string, machine = thisMachine()) {
  if (chosen?.trim()) return named(chosen, command, cwd, machine);
  const { platform, env } = machine;
  if (platform === "win32") {
    const wt = machine.which("wt");
    if (wt) return windowsTerminal(wt, command, cwd);
    // A fixed path, not one found on PATH or in COMSPEC.
    const cmd = `${env.SystemRoot ?? "C:\\Windows"}\\System32\\cmd.exe`;
    return machine.exists(cmd) ? windowsStart(cmd, command, cwd) : undefined;
  }
  if (platform === "darwin") {
    const script = `${machine.tmp()}/wtop-open-${randomUUID()}.command`;
    return machine.exists("/usr/bin/open") ? macTerminal(command, cwd, script) : undefined;
  }
  if (!env.DISPLAY && !env.WAYLAND_DISPLAY) return undefined; // no graphical session to open a window in
  for (const name of [env.TERMINAL, ...LINUX]) {
    const path = name ? machine.which(name) : null;
    if (path) return linuxTerminal(path, command, cwd);
  }
  return undefined;
}
