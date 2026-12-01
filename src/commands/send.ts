// `wtop send <id|name> <message>`: continues a session that is not running, in the background. The only command that
// acts, and only for one session, after showing the command and asking.
import {
  defaultShell,
  display,
  planSend,
  SHELLS,
  type SendPlan,
  type Shell,
  withoutMessage,
} from "@/actions/command.ts";
import { createLedger, recentlySent } from "@/actions/ledger.ts";
import { checkCommandLine, checkFolder, findClaude, type RunResult, runClaimed } from "@/actions/run.ts";
import { findTarget, machineSources, refuseRunning, type Sources } from "@/actions/target.ts";
import { SCHEMA_VERSION } from "@/output/json.ts";
import { confirm } from "./ask.ts";
import { parse, print, requireJsonForFull, UsageError } from "./options.ts";

const OPTIONS = {
  yes: { type: "boolean", short: "y" },
  print: { type: "boolean" },
  shell: { type: "string" },
  json: { type: "boolean" },
  full: { type: "boolean" },
} as const;

/** `-` reads the message from stdin. One trailing line break is dropped, and Windows line breaks become `\n`. */
async function readMessage(value: string): Promise<string> {
  if (value !== "-") return value;
  return (await Bun.stdin.text()).replace(/\r\n/g, "\n").replace(/\n$/, "");
}

function parseShell(value: string | undefined): Shell {
  if (value === undefined) return defaultShell();
  const shell = SHELLS.find((name) => name === value);
  if (!shell) throw new UsageError(`unknown shell "${value}". Use one of: ${SHELLS.join(", ")}`);
  return shell;
}

function record(plan: SendPlan, outcome: string, full: boolean, result?: RunResult) {
  const command = full ? ["claude", ...plan.args] : withoutMessage(plan);
  return { v: SCHEMA_VERSION, id: plan.id, cwd: plan.cwd, command, outcome, exitCode: result?.exitCode };
}

function report(result: RunResult, json: boolean, line: string): void {
  if (result.output.trim()) process.stderr.write(result.output.endsWith("\n") ? result.output : `${result.output}\n`);
  if (json) print([line]);
  if (result.outcome === "copy") {
    const why = `Claude Code started a copy of the session instead of continuing it (${result.note})`;
    throw new Error(`${why}. The copy has the message and is running; \`claude agents\` lists it`);
  }
  if (result.outcome === "failed")
    throw new Error(`claude exited with code ${result.exitCode}, so the message may not have been sent`);
}

export async function send(args: string[], from: Sources = machineSources()): Promise<void> {
  const { values, positionals } = parse(args, OPTIONS);
  const [query, text, extra] = positionals;
  if (!query || text === undefined || extra !== undefined) {
    throw new UsageError("send takes one session id or name and one message (or - to read it from stdin)");
  }
  requireJsonForFull(values);
  const shell = parseShell(values.shell);
  const interactive = Boolean(process.stdin.isTTY && process.stderr.isTTY) && text !== "-";
  if (!values.yes && !values.print && !interactive) {
    throw new UsageError("not asking without a terminal (or with the message on stdin). Pass --yes to send");
  }
  const message = await readMessage(text);
  const target = await findTarget(query, from);
  const plan = planSend(target, message);
  await refuseRunning(target, from);
  await checkFolder(plan.cwd);
  const full = Boolean(values.full);
  if (shell === "powershell" && message.includes('"')) {
    process.stderr.write(
      'wtop: Windows PowerShell 5.1 drops the " from a pasted copy; wtop itself passes it intact.\n',
    );
  }
  if (values.print) return print([values.json ? JSON.stringify(record(plan, "printed", full)) : display(plan, shell)]);
  const executable = findClaude();
  checkCommandLine([executable, ...plan.args]); // before claiming, so a command that cannot start leaves no claim
  // A session wtop woke moments ago may not be listed as running yet, so a second send would start a copy.
  const ledger = createLedger();
  const wait = await ledger.wait(plan.id);
  if (wait > 0) throw recentlySent(plan.id, wait);
  process.stderr.write(`wtop will run:\n  ${display(plan, shell)}\n`);
  if (!values.yes) {
    if (!(await confirm("Send?"))) throw new Error("not sent");
    await refuseRunning(target, from); // It may have started while you read the command.
  }
  const result = await runClaimed(plan, executable, ledger);
  report(result, Boolean(values.json), JSON.stringify(record(plan, result.outcome, full, result)));
}
