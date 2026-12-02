#!/usr/bin/env bun
import { version } from "@/package.json";
import { config } from "./commands/config.ts";
import { ls } from "./commands/ls.ts";
import { UsageError } from "./commands/options.ts";
import { show } from "./commands/show.ts";
import { top } from "./commands/top.ts";
import { watch } from "./commands/watch.ts";
import { web } from "./commands/web.ts";

const HELP = `wtop - see your running and background coding agent sessions

Usage: wtop [options]              Live view of your sessions, like top
       wtop <command> [options]

Commands:
  ls                 Print sessions once
  show <id|name>     Print the details of one session
  watch              Print a line whenever a session changes
  web                Start the local web view
  config             Print the default panels as a config file

Options for the live view, ls, and watch:
  --status <list>    Only these: needs, working, recent, parked, done
  --folder <name>    Only sessions in this folder

Options for the live view, ls, and web:
  --config <path>    Custom panels (default ~/.config/wtop/config.toml, or $WTOP_CONFIG)

Other options:
  ls --panel <name>  Only the sessions in one panel
  ls --closed        Recently closed sessions, with the command that resumes each one
  ls --since <time>  With --closed, how far back to look, such as 12h or 2w (default 30d)
  ls --json          One JSON record per line (watch has it too)
  --full             With --json, include conversation text
  watch --initial    Report the sessions already there, then watch
  show --json        Print one session as JSON
  web --port <n>     Port for the web view (default 4747)
  web --tailnet      Also let allowed people read it through tailscale serve (never funnel)
  web --allow <login>  A tailnet login that may read it, such as alice@example.com; repeat for more
  web --host <name>  The *.ts.net name to accept (default: this computer's, from tailscale status)
  -h, --help         Show this help
  -V, --version      Show the version

In the live view, press ? for the keys and q to quit. Without a terminal, wtop prints the sessions once.

Exit codes: 0 success, 1 failure, 2 usage mistake.
`;

const COMMANDS: Record<string, (args: string[]) => Promise<void>> = { ls, show, watch, web, config };

export async function main(argv: string[]): Promise<number> {
  const [name, ...args] = argv;
  if (argv.includes("--help") || argv.includes("-h")) return (process.stdout.write(HELP), 0);
  if (name === "--version" || name === "-V") return (process.stdout.write(`${version}\n`), 0);
  // No command, or only options, means the live view.
  const live = name === undefined || name.startsWith("-");
  const command = live ? top : Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
  if (!command) {
    process.stderr.write(`wtop: unknown command "${name}"\n\n${HELP}`);
    return 2;
  }
  try {
    await command(live ? argv : args);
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
