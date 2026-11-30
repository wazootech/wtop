#!/usr/bin/env bun
import { version } from "@/package.json";
import { ls } from "./commands/ls.ts";
import { UsageError } from "./commands/options.ts";
import { show } from "./commands/show.ts";
import { watch } from "./commands/watch.ts";
import { web } from "./commands/web.ts";

const HELP = `wtop - see your running and background coding agent sessions

Usage: wtop <command> [options]

Commands:
  ls                 Print sessions once
  show <id|name>     Print the details of one session
  watch              Print a line whenever a session changes
  web                Start the local web view

Options for ls and watch:
  --status <list>    Only these: needs, working, recent, parked, done
  --folder <name>    Only sessions in this folder
  --json             One JSON record per line
  --full             With --json, include conversation text

Other options:
  watch --initial    Report the sessions already there, then watch
  show --json        Print one session as JSON
  web --port <n>     Port for the web view (default 4747)
  -h, --help         Show this help
  -V, --version      Show the version

Exit codes: 0 success, 1 failure, 2 usage mistake.
`;

const COMMANDS: Record<string, (args: string[]) => Promise<void>> = { ls, show, watch, web };

export async function main(argv: string[]): Promise<number> {
  const [name, ...args] = argv;
  if (argv.includes("--help") || argv.includes("-h")) return (process.stdout.write(HELP), 0);
  if (name === "--version" || name === "-V") return (process.stdout.write(`${version}\n`), 0);
  const command = name && Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
  if (!command) {
    process.stderr.write(name ? `wtop: unknown command "${name}"\n\n${HELP}` : HELP);
    return 2;
  }
  try {
    await command(args);
    return 0;
  } catch (error) {
    console.error(`wtop: ${error instanceof Error ? error.message : String(error)}`);
    return error instanceof UsageError ? 2 : 1;
  }
}

if (import.meta.main) {
  // A closed pipe, as in `wtop ls | head -1`, is a normal way to stop.
  process.stdout.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code === "EPIPE") process.exit(0);
    throw error;
  });
  process.exitCode = await main(process.argv.slice(2));
}
