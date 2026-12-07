// What the live view is showing, and how keys and new data change it. No input or output happens here.
import type { ClosedSession } from "@/core/closed.ts";
import { defaultLayout, type Layout } from "@/core/layout.ts";
import { compareSessions, type Session } from "@/core/session.ts";
import type { Filters } from "./filters.ts";
import { groups } from "./groups.ts";

export interface State {
  sessions: Session[];
  /** Sessions closed in the last 30 days, newest first. */
  closed: ClosedSession[];
  layout?: Layout;
  loaded: boolean;
  /** The heading or row the keys are on: `g:<group id>` or `s:<session key>`. It follows the row when rows reorder. */
  cursor?: string;
  /** Keys of the sessions whose rows are open. */
  open: string[];
  /** Groups opened or closed by hand, by group id. The rest keep their default. */
  groups: Record<string, boolean>;
  /** The one panel being shown, counted from 1. */
  filter?: number;
  help: boolean;
  /** The search and folder filter. */
  filters: Filters;
  /** True while the search field takes the keys. */
  searching: boolean;
  /** The highlighted entry of the open folder list, counted from 0 for "All folders". Undefined when it is shut. */
  picking?: number;
  /** True under `wtop --send`, when `s` writes a message. */
  canSend: boolean;
  /** The session whose message field is open. */
  writing?: string;
  /** Unsent messages by session, kept when the field closes. */
  drafts: Record<string, string>;
  /** Comfortable puts each row's headline on a line of its own. */
  density: "compact" | "comfortable";
  /** First line of the board shown. */
  top: number;
  /** Why the latest update failed. The sessions from before are kept. */
  error?: string;
  notice?: string;
  /** A question waiting for `y`, such as whether to open a session. Any other key answers no. */
  confirm?: string;
  updatedAt?: number;
}

export const initialState = (): State => ({
  sessions: [],
  closed: [],
  loaded: false,
  open: [],
  groups: {},
  help: false,
  filters: { query: "" },
  searching: false,
  density: "compact",
  canSend: false,
  drafts: {},
  top: 0,
});

/** The headings and rows the keys move between, in order. */
export function stops(state: State): string[] {
  return groups(state).flatMap((group) => {
    if (!group.open) return [`g:${group.id}`];
    const rows = [...group.sessions, ...group.closed].map((session) => `s:${session.key}`);
    return [`g:${group.id}`, ...rows];
  });
}

/** Where the cursor is, counted in stops. A cursor on nothing that is shown counts as the first stop. */
export const cursorIndex = (state: State) => Math.max(0, stops(state).indexOf(state.cursor ?? ""));

/** The session key under the cursor, if the cursor is on a row. */
export const selectedKey = (state: State) => {
  const at = stops(state)[cursorIndex(state)];
  return at?.startsWith("s:") ? at.slice(2) : undefined;
};

/** Keeps the cursor on the same row. If it is gone, puts it on whatever took its place. */
export function recursor(before: State, after: State): State {
  const all = stops(after);
  if (after.cursor && all.includes(after.cursor)) return after;
  // Before anything was chosen, start on the first row, so Enter opens a session straight away.
  if (!before.cursor) return { ...after, cursor: all.find((stop) => stop.startsWith("s:")) ?? all[0] };
  return { ...after, cursor: all[Math.min(cursorIndex(before), all.length - 1)] };
}

export function withSessions(state: State, update: Update, now: number): State {
  const sessions = [...update.sessions].sort(compareSessions);
  const layout = update.layout ?? defaultLayout(sessions);
  // A panel chosen by number may be gone after the config changes.
  const filter = state.filter && state.filter <= layout.panels.length ? state.filter : undefined;
  const closed = update.closed ?? state.closed;
  const next = { ...state, sessions, closed, layout, loaded: true, filter, error: undefined, updatedAt: now };
  return recursor(state, next);
}

export interface Update {
  sessions: Session[];
  layout?: Layout;
  closed?: ClosedSession[];
}
