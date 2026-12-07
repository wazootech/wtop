// The search and folder filter, matching the same fields as the web view's `matches()` (src/web/index.html).
import type { ClosedSession } from "@/core/closed.ts";
import type { Session } from "@/core/session.ts";

/** What the board is narrowed to. Empty means everything. */
export interface Filters {
  /** The search text, as typed. */
  query: string;
  folder?: string;
}

const has = (texts: (string | undefined)[], query: string) => texts.join(" ").toLowerCase().includes(query);

export function sessionMatches(session: Session, { query, folder }: Filters): boolean {
  if (folder !== undefined && session.folder !== folder) return false;
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const { title, name, needs, nextStep, currentStep, recap, lastReply, lastPrompt, detail } = session;
  const texts = [title, name, session.folder, needs, nextStep, currentStep, recap, lastReply, lastPrompt, detail];
  return has([...texts, session.problem?.text], q);
}

/** Closed rows show only their title, folder, and resume command, so those are what search reads. */
export function closedMatches(session: ClosedSession, { query, folder }: Filters): boolean {
  if (folder !== undefined && session.folder !== folder) return false;
  const q = query.trim().toLowerCase();
  return !q || has([session.title, session.folder, session.resume], q);
}

export const filtering = ({ query, folder }: Filters) => Boolean(query.trim()) || folder !== undefined;

/** Every folder on the board, sorted, for the folder list. */
export function folders(sessions: Session[], closed: ClosedSession[]): string[] {
  return [...new Set([...sessions, ...closed].map((session) => session.folder))].sort();
}
