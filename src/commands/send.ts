// `wtop send <id|name> <message>`: continues a session that is not running, in the background. The only command that
// acts, and only for one session, after showing the command and asking.
import { createInterface } from "node:readline/promises";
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
import { type RunResult, checkFolder, run } from "@/actions/run.ts";
import { findTarget, isRunning, type Sources, type Target } from "@/actions/target.ts";
import { listAgents } from "@/claude/agents.ts";
import { createClosedCollector } from "@/core/closed.ts";
import { createCollector, defaultClaudeDir } from "@/core/collect.ts";
import { SCHEMA_VERSION } from "@/output/json.ts";
import { parse, print, requireJsonForFull, UsageError } from "./options.ts";

const OPTIONS = {
  yes: { type: "boolean", short: "y" },
  print: { type: "boolean" },
  shell: { type: "string" },
  json: { type: "boolean" },
  full: { type: "boolean" },
} as const;

const sources = (): Sources => ({
  collect: createCollector(defaultClaudeDir()),
  collectClosed: createClosedCollector(defaultClaudeDir()),
  listActive: () => listAgents(false),
});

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

async function refuseRunning(target: Target, from: Sources): Promise<void> {
  if (!(await isRunning(target, from))) return;
  throw new Error(
    `session ${target.key.slice(0, 8)} is running, so wtop will not send to it (Claude Code would start a copy). ` +
      "Reply in the session itself, or with Remote Control.",
  );
}

async function confirm(): Promise<boolean> {
  const prompt = createInterface({ input: process.stdin, output: process.stderr });
  try {
    return /^y(es)?$/i.test((await prompt.question("Send? [y/N] ")).trim());
  } finally {
    prompt.close();
  }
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

export async function send(args: string[], from: Sources = sources()): Promise<void> {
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
  // A session wtop woke moments ago may not be listed as running yet, so a second send would start a copy.
  const ledger = createLedger();
  const wait = await ledger.wait(plan.id);
  if (wait > 0) throw recentlySent(plan.id, wait);
  process.stderr.write(`wtop will run:\n  ${display(plan, shell)}\n`);
  if (!values.yes) {
    if (!(await confirm())) throw new Error("not sent");
    await refuseRunning(target, from); // It may have started while you read the command.
  }
  await ledger.claim(plan.id); // fails if another send claimed the session meanwhile
  const result = await run(plan);
  report(result, Boolean(values.json), JSON.stringify(record(plan, result.outcome, full, result)));
}
