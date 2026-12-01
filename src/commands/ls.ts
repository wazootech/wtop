import type { Collect } from "@/core/collect.ts";
import type { Layout } from "@/core/layout.ts";
import { compareSessions, type Session } from "@/core/session.ts";
import { jsonLines, textLines } from "@/output/listing.ts";
import { lsClosed } from "./closed.ts";
import { type Environment, machine } from "./environment.ts";
import {
  FILTER_OPTIONS,
  filterBy,
  parse,
  print,
  rejectExtra,
  requireJsonForFull,
  terminalStyle,
  UsageError,
} from "./options.ts";

/** The matching sessions now, in the usual order. */
export async function snapshot(collect: Collect, matches: (session: Session) => boolean): Promise<Session[]> {
  return (await collect(true)).filter(matches).sort(compareSessions);
}

function findPanel(layout: Layout, name: string) {
  const panel = layout.panels.find((candidate) => candidate.name.toLowerCase() === name.toLowerCase());
  if (panel) return panel;
  const names = layout.panels.map((candidate) => candidate.name).join(", ");
  throw new UsageError(`no panel is named "${name}". The panels are: ${names}`);
}

export async function ls(args: string[], environment: Environment = machine): Promise<void> {
  const { values, positionals } = parse(args, {
    ...FILTER_OPTIONS,
    panel: { type: "string" },
    closed: { type: "boolean" },
    since: { type: "string" },
  });
  rejectExtra(positionals);
  requireJsonForFull(values);
  if (values.closed) return await lsClosed(values, environment);
  if (values.since !== undefined) throw new UsageError("--since only applies with --closed");
  const matches = filterBy(values);
  // Filters apply before the panels.
  const sessions = await snapshot(environment.collector(), matches);
  const layout = await environment.arranger(values.config)(sessions);
  const only = values.panel === undefined ? undefined : findPanel(layout, values.panel);
  const listing = { sessions, layout, only };
  print(values.json ? jsonLines(listing, Boolean(values.full)) : textLines(listing, terminalStyle()));
}
