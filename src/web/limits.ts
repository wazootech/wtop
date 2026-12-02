// A small global rate limit for the web view's actions, and the short list of recent ones the page shows. Both live in
// memory and end with the process.

/** True when one more request fits in the window. At most `max` requests per `windowMs`, across all sessions. */
export function createLimiter(max: number, windowMs: number, now = Date.now): () => boolean {
  const times: number[] = [];
  return () => {
    while (times.length && (times[0] ?? 0) <= now() - windowMs) times.shift();
    if (times.length >= max) return false;
    times.push(now());
    return true;
  };
}

/** One action as the page lists it. Never the message. */
export interface Entry {
  time: number;
  /** The session id, as `wtop ls` shows it. */
  session: string;
  outcome: "sent" | "copy" | "failed" | "refused";
}

/** The last `size` actions, newest first, and how many requests the guard refused. */
export function createLog(size = 20) {
  const entries: Entry[] = [];
  let blocked = 0;
  return {
    add(entry: Entry) {
      entries.unshift(entry);
      entries.length = Math.min(entries.length, size);
    },
    block: () => void blocked++,
    list: () => ({ entries: [...entries], blocked }),
  };
}
