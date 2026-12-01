// What `wtop open` runs in a new terminal: `claude attach` for a background session, `claude --resume` for a closed
// one. It never sends a message and never answers a prompt.
import { BACKGROUND_ID, SESSION_ID } from "@/claude/ids.ts";
import { UNSHOWABLE } from "./command.ts";
import type { Target } from "./target.ts";

export interface OpenPlan {
  cwd: string;
  /** Every argument after `claude`: fixed words and a checked id. */
  args: string[];
}

/** The first characters of the id, with anything that could rewrite the terminal replaced. */
export const shortId = (target: Target) => target.key.slice(0, 8).replace(new RegExp(UNSHOWABLE.source, "gu"), "?");

/** Why a session that is running already is not opened again, and where it is. */
export function runningElsewhere(target: Target): string {
  const where = target.kind === "closed" ? "" : ` (${target.kind ?? "listed"})`;
  return (
    `session ${shortId(target)} is already running${where} in ${target.cwd}. Opening it again would start a second ` +
    "copy. Switch to the terminal it runs in, or use Remote Control"
  );
}

/** Checks what can be checked without the disk. Throws why the session cannot be opened. */
export function planOpen(target: Target): OpenPlan {
  if (!target.cwd || UNSHOWABLE.test(target.cwd)) throw new Error("the session's folder cannot be shown safely");
  if (target.kind === "background") {
    if (!target.job || !BACKGROUND_ID.test(target.job))
      throw new Error(`"${shortId(target)}" has no background id to attach to`);
    return { cwd: target.cwd, args: ["attach", target.job] };
  }
  if (target.kind !== "closed") throw new Error(runningElsewhere(target));
  if (!SESSION_ID.test(target.id)) throw new Error(`"${shortId(target)}" has no full session id to resume`);
  return { cwd: target.cwd, args: ["--resume", target.id] };
}
