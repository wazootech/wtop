// When to tell the person a session needs them: the same rule as the web view's `announce()` (src/web/index.html).
import type { Session } from "@/core/session.ts";

/** A session that started needing you, or asks for something new. */
export interface Announcement {
  title: string;
  folder: string;
  /** What it asks, or "" when it does not say. */
  ask: string;
}

/**
 * Returns what to announce for each update. What was already waiting at the first update stays quiet, as does a
 * session that keeps asking the same thing.
 */
export function createAnnouncer() {
  let asks: Map<string, string> | undefined;
  return (sessions: Session[]): Announcement[] => {
    const next = new Map<string, string>();
    const out: Announcement[] = [];
    for (const session of sessions) {
      if (session.status !== "needs") continue;
      const previous = asks?.get(session.key);
      const ask = session.needs || previous || "";
      next.set(session.key, ask);
      const isNew = previous === undefined || (previous !== "" && ask !== previous);
      if (asks && isNew) out.push({ title: session.title || session.name, folder: session.folder, ask });
    }
    asks = next;
    return out;
  };
}
