import { createCollector, defaultClaudeDir } from "@/core/collect.ts";
import type { Session } from "@/core/session.ts";
import { toRecord } from "@/output/json.ts";
import { age, plain } from "@/output/text.ts";
import { parse, print, requireJsonForFull, UsageError } from "./options.ts";

/** Matches an exact id or name first, then the start of an id. */
export function findSession(sessions: Session[], query: string): Session {
  const exact = sessions.filter((session) => session.key === query || session.name === query);
  const matches = exact.length ? exact : sessions.filter((session) => session.key.startsWith(query));
  const [first, second] = matches;
  if (!first) throw new Error(`no session matches "${query}". Run \`wtop ls\` to see them.`);
  if (second) {
    const ids = matches.map((session) => session.key.slice(0, 8)).join(", ");
    throw new Error(`"${query}" matches more than one session: ${ids}`);
  }
  return first;
}

export function describe(session: Session, now: number): string[] {
  const facts: [string, string | number | undefined][] = [
    ["Title", session.title],
    ["Name", session.name],
    ["Id", session.key],
    ["Status", `${session.status} (${session.state})`],
    ["Folder", session.cwd],
    ["Active", session.lastActivity ? `${age(session.lastActivity, now)} ago` : undefined],
    ["Waiting", session.waitingSince ? age(session.waitingSince, now) : undefined],
    ["Model", session.model],
    ["Context", session.contextTokens],
    ["Subagents", session.subagents],
    ["Problem", session.problem && (session.problem.text ?? session.problem.kind)],
    ["Waiting on", session.needs],
    ["Next step", session.nextStep],
    ["Recap", session.recap],
    ["Last reply", session.lastReply ?? session.detail],
    ["Your last message", session.lastPrompt],
    ["Open", session.attach],
  ];
  const lines = facts.flatMap(([name, value]) =>
    value === undefined || value === "" ? [] : [`${name}: ${plain(String(value))}`],
  );
  return [...lines, ...session.prs.map((pr) => `Pull request: ${plain(pr.url)}`)];
}

export async function show(args: string[]): Promise<void> {
  const { values, positionals } = parse(args, { json: { type: "boolean" }, full: { type: "boolean" } });
  const [query, extra] = positionals;
  if (!query || extra) throw new UsageError("show takes one session id or name");
  requireJsonForFull(values);
  const session = findSession(await createCollector(defaultClaudeDir())(true), query);
  if (values.json) print([JSON.stringify(toRecord(session, Boolean(values.full)))]);
  else print(describe(session, Date.now()));
}
