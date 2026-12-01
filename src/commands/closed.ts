// `wtop ls --closed`: recently closed sessions, with the command that resumes each one.
import { DEFAULT_SINCE_MS } from "@/core/closed.ts";
import { closedRecord, closedTable } from "@/output/closed.ts";
import type { Environment } from "./environment.ts";
import { print, terminalStyle, UsageError } from "./options.ts";

const UNITS: Record<string, number> = { m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 };

/** A duration such as `90m`, `12h`, `30d`, or `2w`, in milliseconds. */
export function parseDuration(text: string): number {
  const match = /^(\d+)([mhdw])$/.exec(text.trim());
  const ms = match ? Number(match[1]) * (UNITS[match[2] ?? ""] ?? 0) : 0;
  if (!ms) throw new UsageError(`invalid duration "${text}". Use a number and m, h, d, or w, such as 30d`);
  return ms;
}

interface ClosedValues {
  since?: string;
  status?: string[];
  panel?: string;
  folder?: string;
  json?: boolean;
  full?: boolean;
}

export async function lsClosed(values: ClosedValues, environment: Environment): Promise<void> {
  if (values.status || values.panel) throw new UsageError("--closed cannot be combined with --status or --panel");
  const sinceMs = values.since === undefined ? DEFAULT_SINCE_MS : parseDuration(values.since);
  // Closed means no listed session owns the transcript, so the list comes first.
  const owners = await environment.collector()(true);
  const closed = await environment.closedCollector()(owners, sinceMs);
  const shown = closed.filter((session) => !values.folder || session.folder === values.folder);
  const full = Boolean(values.full);
  print(values.json ? shown.map((s) => JSON.stringify(closedRecord(s, full))) : closedTable(shown, terminalStyle()));
}
