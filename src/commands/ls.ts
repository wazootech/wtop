import { createCollector, defaultClaudeDir } from "@/core/collect.ts";
import { compareSessions } from "@/core/session.ts";
import { toRecord } from "@/output/json.ts";
import { table } from "@/output/text.ts";
import { FILTER_OPTIONS, filterBy, parse, print, rejectExtra, requireJsonForFull, terminalStyle } from "./options.ts";

export async function ls(args: string[]): Promise<void> {
  const { values, positionals } = parse(args, FILTER_OPTIONS);
  rejectExtra(positionals);
  requireJsonForFull(values);
  const matches = filterBy(values);
  const sessions = (await createCollector(defaultClaudeDir())(true)).filter(matches).sort(compareSessions);
  if (values.json) print(sessions.map((session) => JSON.stringify(toRecord(session, Boolean(values.full)))));
  else print(table(sessions, terminalStyle()));
}
