#!/usr/bin/env bun
import { version } from "@/package.json";
import { config } from "./commands/config.ts";
import { ls } from "./commands/ls.ts";
import { UsageError } from "./commands/options.ts";
import { show } from "./commands/show.ts";
import { top } from "./commands/top.ts";
import { watch } from "./commands/watch.ts";
import { web } from "./commands/web.ts";
import type { Opener } from "./tui/open.ts";
import type { Sender } from "./tui/send.ts";

const HELP = `wtop - see your running and background coding agent sessions

Usage: wtop [options]              Live view of your sessions, like top
       wtop <command> [options]

Commands:
  ls                 Print sessions once
  show <id|name>     Print the details of one session
  watch              Print a line whenever a session changes
  web                Start the local web view
  config             Print the default panels as a config file
  send <id|name> <message>
                     Continue a session that is not running, in the background.
                     Shows the command and asks first. - reads the message from stdin
  open <id|name>     Open a session in a new terminal window: claude attach for a
                     background session, claude --resume for a closed one. Asks first

Options for the live view, ls, and watch:
  --status <list>    Only these: needs, working, recent, parked, done
  --folder <name>    Only sessions in this folder

Options for the live view:
  --quiet            No bell or desktop notification when a session starts needing you
  --send             Let s send a message to a done or closed session, after showing the command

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
  web --port <n>     Port for the web view (default 4747, or the next free port)
  web --send         Let the web view send to a session that is not running (off by default)
  web --tailnet      Also let allowed people read it through tailscale serve (never funnel)
  web --allow <login>  A tailnet login that may read it, such as alice@example.com; repeat for more
  web --host <name>  The *.ts.net name to accept (default: this computer's, from tailscale status)
  send --yes         Send without asking (needed without a terminal)
  send --print       Print the command instead of running it
  send --shell <s>   Quote the shown command for posix or powershell
  send --json        Print the result as JSON (the message only with --full)
  open --yes         Open without asking (needed without a terminal)
  open --print       Print the command instead of running it
  open --shell <s>   Quote the shown command for posix or powershell
  open --terminal <t>  The terminal to use, as words or a JSON array (or $WTOP_TERMINAL)
  -h, --help         Show this help
  -V, --version      Show the version

In the live view, press ? for the keys and q to quit. Without a terminal, wtop prints the sessions once.

Exit codes: 0 success, 1 failure, 2 usage mistake.
`;

// `send` and `open` load only when run, so no other command loads the code that acts (src/actions/). `lint:imports`
// allows them only as dynamic imports.
const COMMANDS: Record<string, (args: string[]) => Promise<void>> = {
  ls,
  show,
  watch,
  web,
  config,
  send: async (args) => (await import("./commands/send.ts")).send(args),
  open: async (args) => (await import("./commands/open.ts")).open(args),
};
// The live view opens sessions through this, so it never imports an action itself. It loads on the first `o`.
const opener: Opener = { prepare: async (key) => (await import("./commands/open.ts")).liveOpener().prepare(key) };
// Under `wtop --send`, the `s` key sends through this. It loads on the first message, with one ledger for the view.
let loaded: Promise<Sender> | undefined;
const sender: Sender = {
  prepare: async (key, message) => {
    loaded ??= import("./commands/live-send.ts").then(
      (module) => module.liveSender(),
      (error: unknown) => ((loaded = undefined), Promise.reject(error)), // the next `s` tries again
    );
    return (await loaded).prepare(key, message);
  },
};
const live = (args: string[]) => top(args, undefined, { opener, sender });

export async function main(argv: string[]): Promise<number> {
  const [name, ...args] = argv;
  // After `--`, every argument is text, such as a message for send.
  const options = argv.includes("--") ? argv.slice(0, argv.indexOf("--")) : argv;
  if (options.includes("--help") || options.includes("-h")) return (process.stdout.write(HELP), 0);
  if (name === "--version" || name === "-V") return (process.stdout.write(`${version}\n`), 0);
  // No command, or only options, means the live view.
  const bare = name === undefined || name.startsWith("-");
  const command = bare ? live : Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
  if (!command) {
    process.stderr.write(`wtop: unknown command "${name}"\n\n${HELP}`);
    return 2;
  }
  try {
    await command(bare ? argv : args);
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
