import type { Session, Status } from "./session.ts";

export interface Change {
  event: "added" | "changed" | "removed";
  session: Session;
  previousStatus?: Status;
}

/** A change worth reporting is a new status, or a waiting session asking for something different. */
function differs(before: Session, after: Session): boolean {
  if (before.status !== after.status) return true;
  return Boolean(before.needs && after.needs && before.needs !== after.needs);
}

export function diffSessions(before: Session[], after: Session[]): Change[] {
  const previous = new Map(before.map((session) => [session.key, session]));
  const changes: Change[] = after.flatMap((session): Change[] => {
    const old = previous.get(session.key);
    if (!old) return [{ event: "added", session }];
    return differs(old, session) ? [{ event: "changed", session, previousStatus: old.status }] : [];
  });
  const current = new Set(after.map((session) => session.key));
  for (const session of before) {
    if (!current.has(session.key)) changes.push({ event: "removed", session, previousStatus: session.status });
  }
  return changes;
}
