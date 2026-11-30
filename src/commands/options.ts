// Options and helpers shared by the commands.
import { parseArgs, type ParseArgsOptionsConfig } from "node:util";
import { type Session, type Status, STATUSES } from "@/core/session.ts";
import type { Style } from "@/output/text.ts";

/** A mistake in how the command was typed. The CLI exits with code 2. */
export class UsageError extends Error {}

export const FILTER_OPTIONS = {
  status: { type: "string", multiple: true },
  folder: { type: "string" },
  config: { type: "string" },
  json: { type: "boolean" },
  full: { type: "boolean" },
} satisfies ParseArgsOptionsConfig;

export function parse<T extends ParseArgsOptionsConfig>(args: string[], options: T) {
  try {
    return parseArgs({ args, options, allowPositionals: true, strict: true });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }
}

const isStatus = (value: string): value is Status => (STATUSES as readonly string[]).includes(value);

/** Accepts repeated flags and comma-separated lists, such as `--status needs,working`. */
export function filterBy(values: { status?: string[]; folder?: string }): (session: Session) => boolean {
  const wanted = (values.status ?? []).flatMap((value) => value.split(",")).filter(Boolean);
  const unknown = wanted.find((value) => !isStatus(value));
  if (unknown) throw new UsageError(`unknown status "${unknown}". Use one of: ${STATUSES.join(", ")}`);
  return (session) =>
    (!wanted.length || wanted.includes(session.status)) && (!values.folder || session.folder === values.folder);
}

export function requireJsonForFull(values: { json?: boolean; full?: boolean }): void {
  if (values.full && !values.json) throw new UsageError("--full only applies to --json output");
}

export function rejectExtra(positionals: string[]): void {
  if (positionals.length) throw new UsageError(`unexpected argument "${positionals[0]}"`);
}

export function terminalStyle(): Style {
  const tty = Boolean(process.stdout.isTTY);
  return { tty, color: tty && !process.env.NO_COLOR, width: process.stdout.columns || 100, now: Date.now() };
}

export const print = (lines: string[]) => {
  if (lines.length) process.stdout.write(`${lines.join("\n")}\n`);
};
