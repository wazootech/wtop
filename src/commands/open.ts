// `wtop open <id|name>`: opens a session in a new terminal window, in its folder, under the same id. It starts the
// terminal and nothing more: it sends no message and never answers a prompt. The live view's `o` key uses it too.
import { defaultShell, SHELLS, type Shell } from "@/actions/command.ts";
import { findLauncher } from "@/actions/launch/find.ts";
import { showIn, showLaunch, startTerminal } from "@/actions/launch/start.ts";
import type { Launch } from "@/actions/launch/terminals.ts";
import { createLedger, recentlySent } from "@/actions/ledger.ts";
import { planOpen, runningElsewhere } from "@/actions/open.ts";
import { checkFolder, findClaude } from "@/actions/run.ts";
import { findRunning, findTarget, machineSources, type Sources, type Target } from "@/actions/target.ts";
import type { Opener } from "@/tui/open.ts";
import { confirm } from "./ask.ts";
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
  /** Checks again, claims a closed session, and starts the terminal. The claim is given back if that fails. */
  start: (launch: Launch) => Promise<void>;
}

/**
 * A closed session must not be running, and wtop must not have sent to or opened it moments ago: Claude Code may not
 * list it as running yet, so opening it again would start a second copy.
 */
async function refuseBusy(target: Target, from: Sources, ledger = createLedger()): Promise<void> {
  if (target.kind !== "closed") return;
  const wait = await ledger.wait(target.id);
  if (wait > 0) throw recentlySent(target.id, wait);
  if (await findRunning(target, from)) throw new Error(runningElsewhere(target));
}

/** Finds and checks the session, and picks the terminal. Runs nothing. */
async function prepare(query: string, from: Sources, terminal = process.env.WTOP_TERMINAL): Promise<Prepared> {
  const target = await findTarget(query, from);
  const plan = planOpen(target);
  await refuseBusy(target, from);
  await checkFolder(plan.cwd);
  const launch = findLauncher({ program: findClaude(), args: plan.args }, plan.cwd, terminal);
  const start = async (chosen: Launch) => {
    const ledger = createLedger();
    await refuseBusy(target, from, ledger); // It may have started while you read the command.
    // A send right after this open must wait too, until Claude Code lists the session as running.
    if (target.kind === "closed") await ledger.claim(target.id);
    try {
      await startTerminal(chosen);
    } catch (error) {
      if (target.kind === "closed") await ledger.release(target.id);
      throw error;
    }
  };
  return { launch, start, manual: (shell) => showIn(plan.cwd, ["claude", ...plan.args], shell) };
}

const NO_TERMINAL = "found no terminal to open it in. Run the command yourself, or set WTOP_TERMINAL";

function pickShell(value: string | undefined): Shell {
  const shell = value === undefined ? defaultShell() : SHELLS.find((name) => name === value);
  if (!shell) throw new UsageError(`unknown shell "${value}". Use one of: ${SHELLS.join(", ")}`);
  return shell;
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
  const { launch, manual, start } = await prepare(query, from, values.terminal);
  if (!launch) {
    print([manual(shell)]);
    throw new Error(NO_TERMINAL);
  }
  if (values.print) return print([showLaunch(launch, shell)]);
  process.stderr.write(`wtop will open a new terminal with:\n  ${showLaunch(launch, shell)}\n`);
  if (!values.yes && !(await confirm("Open?"))) throw new Error("not opened");
  await start(launch);
  process.stderr.write(`wtop: opened in ${launch.name}\n`);
}

/** The live view's `o` key: the same checks, the same command, and the view asks before opening. */
export const liveOpener = (from: Sources = machineSources()): Opener => ({
  async prepare(key) {
    const { launch, manual, start } = await prepare(key, from);
    if (!launch) throw new Error(`${NO_TERMINAL}: ${manual(defaultShell())}`);
    const command = showLaunch(launch, defaultShell()).replace("\n", " ");
    return {
      command,
      open: async () => {
        await start(launch);
        return `opened in ${launch.name}`;
      },
    };
  },
});
