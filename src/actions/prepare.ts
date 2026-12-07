// Every check before continuing a session, shared by the web view's send and the live view's: the message, the cooldown,
// whether the session runs, its folder, and `claude`. Run it again when confirming, since the session may have started.
import { planSend, type SendPlan, withoutMessage } from "./command.ts";
import { type Ledger, recentlySent } from "./ledger.ts";
import { checkCommandLine, checkFolder, findClaude, type RunResult, runClaimed } from "./run.ts";
import { refuseRunning, type Sources, type Target } from "./target.ts";

/** What sending needs from outside. Tests pass stand-ins. */
export interface SendDeps {
  sources: Sources;
  ledger: Ledger;
  /** The `claude` to run; by default, the one on PATH. */
  executable?: string;
}

export interface PreparedSend {
  plan: SendPlan;
  /** The command without the message, to show before asking. */
  argv: string[];
  /** Claims the session and runs the command. */
  run: () => Promise<RunResult>;
}

/** Refuses a session wtop sent to moments ago, or one Claude Code lists as running. */
async function refuseBusy(target: Target, id: string, { sources, ledger }: SendDeps): Promise<void> {
  const left = await ledger.wait(id);
  if (left > 0) throw recentlySent(id, left);
  await refuseRunning(target, sources);
}

export async function prepareSend(target: Target, message: string, deps: SendDeps): Promise<PreparedSend> {
  const plan = planSend(target, message);
  await refuseBusy(target, plan.id, deps);
  await checkFolder(plan.cwd);
  const claude = deps.executable ?? findClaude();
  checkCommandLine([claude, ...plan.args]); // before claiming, so a command that cannot start leaves no claim
  // Claimed before running, so a second send to this session fails there.
  return { plan, argv: withoutMessage(plan), run: () => runClaimed(plan, claude, deps.ledger) };
}
