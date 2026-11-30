import { createCollector, defaultClaudeDir } from "@/core/collect.ts";
import type { Session } from "@/core/session.ts";
import { describe } from "@/output/detail.ts";
import { toRecord } from "@/output/json.ts";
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

export async function show(args: string[]): Promise<void> {
  const { values, positionals } = parse(args, { json: { type: "boolean" }, full: { type: "boolean" } });
  const [query, extra] = positionals;
  if (!query || extra) throw new UsageError("show takes one session id or name");
  requireJsonForFull(values);
  const session = findSession(await createCollector(defaultClaudeDir())(true), query);
  if (values.json) print([JSON.stringify(toRecord(session, Boolean(values.full)))]);
  else print(describe(session, Date.now()));
}
