// What `wtop ls --closed` prints. Closed sessions have no status; see "Closed session record" in docs/json.md.
import type { ClosedSession } from "@/core/closed.ts";
import { iso, messages, SCHEMA_VERSION } from "./json.ts";
import { age, FOLDER_LIMIT, plain, type Style } from "./text.ts";
import { cut, pad, width } from "./width.ts";

export function closedRecord(session: ClosedSession, full: boolean) {
  return {
    v: SCHEMA_VERSION,
    id: session.key,
    title: session.title,
    folder: session.folder,
    cwd: session.cwd,
    lastActivity: iso(session.lastActivity),
    model: session.model,
    pullRequests: session.prs.map((pr) => pr.url),
    resume: session.resume,
    resumeIn: session.resumeIn,
    messages: full ? messages(session) : undefined,
  };
}

const title = (session: ClosedSession) => plain(session.title || "(untitled)");

/** Full ids, since `claude --resume` needs one. Piped: id, last activity, folder, and title, tab-separated. */
export function closedTable(sessions: ClosedSession[], style: Style): string[] {
  if (!style.tty) {
    return sessions.map((s) => [s.key, iso(s.lastActivity) ?? "", plain(s.folder), title(s)].join("\t"));
  }
  const folder = Math.min(Math.max(6, ...sessions.map((s) => width(plain(s.folder)))), FOLDER_LIMIT);
  const used = 36 + 4 + folder + 6;
  const rows = sessions.map((s) => {
    const cells = [s.key, age(s.lastActivity, style.now).padStart(4), pad(cut(plain(s.folder), folder), folder)];
    return [...cells, cut(title(s), Math.max(10, style.width - used))].join("  ");
  });
  return [["ID".padEnd(36), " AGE", "FOLDER".padEnd(folder), "TITLE"].join("  "), ...rows];
}
