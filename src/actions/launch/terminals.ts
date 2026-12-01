// How each terminal is told to run a command in a new window. Only builds argument lists; nothing runs here.
//
// The session's folder comes from a transcript, so it never goes into a command line that a terminal or cmd.exe parses:
// the terminal is started in that folder instead. The command is the full path of `claude`, fixed words, and an id
// that was checked to hold only letters, digits, and dashes.
import { quotePosix } from "@/core/shell.ts";

export interface Command {
  /** The full path of `claude`, from PATH. */
  program: string;
  args: string[];
}

export interface Launch {
  /** The terminal, for messages. */
  name: string;
  argv: string[];
  /** The session's folder. The terminal starts in it. */
  cwd: string;
  /** Windows only: `argv` is joined with spaces and nothing else, because cmd.exe does not follow the usual quoting. */
  verbatim?: boolean;
  /** macOS only: a script that `argv` opens, written just before it runs. */
  script?: { path: string; text: string };
}

/** The last part of a path, on any system: the tests build Windows paths on Linux too. */
const nameOf = (path: string) => path.split(/[\\/]/).at(-1) ?? path;

export const words = (command: Command) => [command.program, ...command.args];

// Words no shell or terminal reads anything into.
const PLAIN = /^[\w./\\:+,=@-]+$/;
// What cmd.exe reads even inside double quotes, and what would end the quotes.
const CMD_READS = /["%!\p{Cc}]/u;

/** Windows Terminal. `-d .` opens the new window in the folder wt.exe was started in. */
export function windowsTerminal(wt: string, command: Command, cwd: string): Launch {
  // wt.exe splits its command line at every `;`, even inside quotes, and reads what follows as a new command.
  if (words(command).some((word) => word.includes(";")))
    throw new Error(`Windows Terminal would split ${command.program}`);
  return { name: "Windows Terminal", argv: [wt, "-w", "new", "-d", ".", "--", ...words(command)], cwd };
}

/** `cmd.exe /c start`, which opens a console window. cmd.exe's own command line holds no value from a transcript. */
export function windowsStart(cmd: string, command: Command, cwd: string): Launch {
  if (cwd.startsWith("\\\\")) throw new Error("cmd.exe cannot start in a network folder. Install Windows Terminal");
  if (CMD_READS.test(command.program) || !command.args.every((arg) => PLAIN.test(arg))) {
    throw new Error(`cmd.exe would read characters in ${command.program}. Install Windows Terminal`);
  }
  // /d skips AutoRun commands and /v:off turns off `!` expansion. `start` takes the first quoted word as a title.
  const argv = [cmd, "/d", "/v:off", "/c", "start", '"wtop"', `"${command.program}"`, ...command.args];
  return { name: "a console window", argv, cwd, verbatim: true };
}

/** Terminal.app opens a `.command` script. The script runs under /bin/sh and deletes itself first. */
export function macTerminal(command: Command, cwd: string, path: string): Launch {
  const run = `cd -- ${quotePosix(cwd)} && exec ${words(command).map(quotePosix).join(" ")}`;
  const text = `#!/bin/sh\nrm -f -- "$0"\n${run}\n`;
  return { name: "Terminal", argv: ["/usr/bin/open", "-a", "Terminal", path], cwd, script: { path, text } };
}

/** gnome-terminal and konsole are also told the folder, as one argument. Other terminals start in it. */
export function linuxTerminal(path: string, command: Command, cwd: string): Launch {
  const name = nameOf(path);
  if (name === "gnome-terminal") {
    return { name, argv: [path, `--working-directory=${cwd}`, "--", ...words(command)], cwd };
  }
  if (name === "konsole") return { name, argv: [path, "--workdir", cwd, "-e", ...words(command)], cwd };
  // xterm runs `-e program args...` as given. Others, including some behind x-terminal-emulator, join those words and
  // split them again or hand them to a shell, so they get only words that mean the same either way.
  if (name !== "xterm" && !words(command).every((word) => PLAIN.test(word))) {
    throw new Error(`${name} may pass ${command.program} to a shell. Set WTOP_TERMINAL`);
  }
  return { name, argv: [path, "-e", ...words(command)], cwd };
}

const json = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/**
 * A terminal given by `--terminal` or `WTOP_TERMINAL`: a JSON array of strings, or words separated by spaces. `{cwd}`
 * in a word becomes the folder, and a word that is exactly `{command}` becomes the command; without one, the command
 * goes last. The words are arguments, never a shell command.
 */
export function parseTemplate(text: string): string[] {
  const parsed = text.trim().startsWith("[") ? json(text) : text.trim().split(/\s+/);
  if (!Array.isArray(parsed) || !parsed.length || !parsed.every((word) => typeof word === "string" && word)) {
    throw new Error('the terminal must be words, or a JSON array of strings, such as ["kitty", "{command}"]');
  }
  return parsed;
}

// Programs that read a word as code: shells, interpreters, and programs that hand their words to a shell.
const READS_CODE = new RegExp(
  "^(sh|bash|zsh|fish|dash|ksh|mksh|ash|csh|tcsh|nu|xonsh|elvish|pwsh|powershell|cmd|wsl|ssh|osascript|" +
    "python[0-9.]*|py|node|nodejs|bun|bunx|deno|ruby|perl|php|lua|tclsh)$",
  "i",
);
/** A program's name without folder or extension, so `C:\PS\pwsh.EXE` and `python3.12` are recognised. */
const programOf = (word: string) => nameOf(word).replace(/\.[^.]*$/, "");

/**
 * `{cwd}` puts the folder in an argument, which is safe only for a program that does not read it as code. So the
 * template may not name a shell or interpreter before the word that holds `{cwd}`, as in `bash -c "cd {cwd}"`.
 */
function refuseCodeWithFolder(template: string[], path: string): void {
  const last = template.findLastIndex((word) => word.includes("{cwd}"));
  if (last < 0) return;
  const reader = [path, ...template.slice(0, last + 1)].find((word) => READS_CODE.test(programOf(word)));
  if (!reader) return;
  throw new Error(
    `${nameOf(reader)} would read the folder in {cwd} as code, so wtop does not fill it in. Drop {cwd}: the ` +
      "terminal already starts in the session's folder",
  );
}

export function fromTemplate(template: string[], path: string, command: Command, cwd: string): Launch {
  refuseCodeWithFolder(template, path);
  // A function as the replacement, so `$&` or `{command}` in the folder stays as it is.
  const fill = (word: string) => (word === "{command}" ? words(command) : [word.replaceAll("{cwd}", () => cwd)]);
  const rest = template.includes("{command}") ? [] : words(command);
  const argv = [path, ...template.slice(1).flatMap(fill), ...rest];
  if (/^wt(\.exe)?$/i.test(nameOf(path)) && argv.some((word) => word.includes(";"))) {
    throw new Error("Windows Terminal reads ; as the start of a new command, and an argument holds one");
  }
  return { name: nameOf(path), argv, cwd };
}
