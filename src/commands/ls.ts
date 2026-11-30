import { type Collect, createCollector, defaultClaudeDir } from "@/core/collect.ts";
import { compareSessions, type Session } from "@/core/session.ts";
import { toRecord } from "@/output/json.ts";
import { table } from "@/output/text.ts";
import { FILTER_OPTIONS, filterBy, parse, print, rejectExtra, requireJsonForFull, terminalStyle } from "./options.ts";

/** The matching sessions now, in listing order. */
export async function snapshot(collect: Collect, matches: (session: Session) => boolean): Promise<Session[]> {
  return (await collect(true)).filter(matches).sort(compareSessions);
}

export async function ls(args: string[]): Promise<void> {
  const { values, positionals } = parse(args, FILTER_OPTIONS);
  rejectExtra(positionals);
  requireJsonForFull(values);
  const matches = filterBy(values);
  const sessions = await snapshot(createCollector(defaultClaudeDir()), matches);
  if (values.json) print(sessions.map((session) => JSON.stringify(toRecord(session, Boolean(values.full)))));
  else print(table(sessions, terminalStyle()));
}
