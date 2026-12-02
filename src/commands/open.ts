// `wtop open <id|name>`: opens a session in a new terminal window, in its folder, under the same id. It starts the
// terminal and nothing more: it sends no message and never answers a prompt. The live view's `o` key uses it too.
import { createInterface } from "node:readline/promises";
import { defaultShell, SHELLS, type Shell } from "@/actions/command.ts";
import { findLauncher } from "@/actions/launch/find.ts";
import { showIn, showLaunch, startTerminal } from "@/actions/launch/start.ts";
import type { Launch } from "@/actions/launch/terminals.ts";
import { planOpen, runningElsewhere } from "@/actions/open.ts";
import { checkFolder, findClaude } from "@/actions/run.ts";
import { findTarget, isRunning, machineSources, type Sources } from "@/actions/target.ts";
import type { Opener } from "@/tui/open.ts";
import { parse, print, UsageError } from "./options.ts";

const OPTIONS = {
  yes: { type: "boolean", short: "y" },
  print: { type: "boolean" },
  shell: { type: "string" },
  terminal: { type: "string" },
} as const;

interface Prepared {
  /** Missing when no terminal was found. */
  launch?: Launch;
  /** The command to run by hand when there is no terminal to open. */
  manual: (shell: Shell) => string;
  /** Checks again, just before opening, that a closed session has not started in the meantime. */
  recheck: () => Promise<void>;
}

/** Finds and checks the session, and picks the terminal. Runs nothing. */
async function prepare(query: string, from: Sources, terminal = process.env.WTOP_TERMINAL): Promise<Prepared> {
  const target = await findTarget(query, from);
  const plan = planOpen(target);
  const recheck = async () => {
    if (target.kind === "closed" && (await isRunning(target, from))) throw new Error(runningElsewhere(target));
  };
  await recheck();
  await checkFolder(plan.cwd);
  const launch = findLauncher({ program: findClaude(), args: plan.args }, plan.cwd, terminal);
  return { launch, recheck, manual: (shell) => showIn(plan.cwd, ["claude", ...plan.args], shell) };
}

const NO_TERMINAL = "found no terminal to open it in. Run the command yourself, or set WTOP_TERMINAL";

function pickShell(value: string | undefined): Shell {
  const shell = value === undefined ? defaultShell() : SHELLS.find((name) => name === value);
  if (!shell) throw new UsageError(`unknown shell "${value}". Use one of: ${SHELLS.join(", ")}`);
  return shell;
}

async function confirm(): Promise<boolean> {
  const prompt = createInterface({ input: process.stdin, output: process.stderr });
  try {
    return /^y(es)?$/i.test((await prompt.question("Open? [y/N] ")).trim());
  } finally {
    prompt.close();
  }
}

export async function open(args: string[], from: Sources = machineSources()): Promise<void> {
  const { values, positionals } = parse(args, OPTIONS);
  const [query, extra] = positionals;
  if (!query || extra !== undefined) throw new UsageError("open takes one session id or name");
  const shell = pickShell(values.shell);
  const interactive = Boolean(process.stdin.isTTY && process.stderr.isTTY);
  if (!values.yes && !values.print && !interactive) {
    throw new UsageError("not asking without a terminal. Pass --yes to open");
  }
  const { launch, manual, recheck } = await prepare(query, from, values.terminal);
  if (!launch) {
    print([manual(shell)]);
    throw new Error(NO_TERMINAL);
  }
  if (values.print) return print([showLaunch(launch, shell)]);
  process.stderr.write(`wtop will open a new terminal with:\n  ${showLaunch(launch, shell)}\n`);
  if (!values.yes) {
    if (!(await confirm())) throw new Error("not opened");
    await recheck(); // It may have started while you read the command.
  }
  await startTerminal(launch);
  process.stderr.write(`wtop: opened in ${launch.name}\n`);
}

/** The live view's `o` key: the same checks, the same command, and the view asks before opening. */
export const liveOpener = (from: Sources = machineSources()): Opener => ({
  async prepare(key) {
    const { launch, manual, recheck } = await prepare(key, from);
    if (!launch) throw new Error(`${NO_TERMINAL}: ${manual(defaultShell())}`);
    const command = showLaunch(launch, defaultShell()).replace("\n", " ");
    return {
      command,
      open: async () => {
        await recheck();
        await startTerminal(launch);
        return `opened in ${launch.name}`;
      },
    };
  },
});
