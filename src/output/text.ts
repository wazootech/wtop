// Human-readable output: aligned and colored in a terminal, tab-separated when piped.
import type { Session, Status } from "@/core/session.ts";
import { cut, pad, width } from "./width.ts";

export const FOLDER_LIMIT = 24;

export interface Style {
  tty: boolean;
  color: boolean;
  width: number;
  now: number;
}

const COLORS: Record<Status, number> = { needs: 33, working: 34, recent: 37, parked: 90, done: 32 };

/**
 * Session text comes from conversations, so strip anything that could control the terminal, and the invisible
 * direction marks that can make text display in a different order from how it is written.
 */
export const plain = (text: string) =>
  text
    .replace(/\p{Bidi_Control}+/gu, "")
    .replace(/\p{Cc}+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

export function age(since: number | undefined, now: number): string {
  if (!since) return "-";
  const minutes = Math.floor((now - since) / 60000);
  if (minutes < 1) return "<1m";
  if (minutes < 60) return `${minutes}m`;
  return minutes < 1440 ? `${Math.floor(minutes / 60)}h` : `${Math.floor(minutes / 1440)}d`;
}

export const paint = (text: string, status: Status, style: Style) =>
  style.color ? `\u001b[${COLORS[status]}m${text}\u001b[0m` : text;

const shortId = (session: Session) => session.key.slice(0, 8);
const label = (session: Session) => plain(session.title || session.name);

function piped(session: Session): string {
  const at = session.lastActivity ? new Date(session.lastActivity).toISOString() : "";
  return [shortId(session), session.status, at, plain(session.folder), label(session)].join("\t");
}

/** In a terminal the age of a waiting session is how long it has waited; otherwise how long since activity. */
export function table(sessions: Session[], style: Style): string[] {
  if (!style.tty) return sessions.map(piped);
  const widest = Math.max(6, ...sessions.map((session) => width(plain(session.folder))));
  const folder = Math.min(widest, FOLDER_LIMIT);
  const used = 8 + 7 + 4 + folder + 8;
  const rows = sessions.map((session) => {
    const since = session.status === "needs" ? session.waitingSince : session.lastActivity;
    const status = paint(session.status.padEnd(7), session.status, style);
    const title = cut(label(session), Math.max(10, style.width - used));
    const cells = [shortId(session), status, age(since, style.now).padStart(4)];
    return [...cells, pad(cut(plain(session.folder), folder), folder), title].join("  ");
  });
  const header = ["ID".padEnd(8), "STATUS".padEnd(7), " AGE", "FOLDER".padEnd(folder), "TITLE"].join("  ");
  return [header, ...rows];
}
