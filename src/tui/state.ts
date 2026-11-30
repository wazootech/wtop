// What the live view is showing, and how keys and new data change it. No input or output happens here.
import { compareSessions, type Session, type Status, STATUSES } from "@/core/session.ts";

export interface State {
  sessions: Session[];
  loaded: boolean;
  /** Key of the selected session, so the selection follows it when rows reorder. */
  selected?: string;
  filter?: Status;
  view: "list" | "detail" | "help";
  /** First list row shown. */
  top: number;
  /** First detail line shown. */
  scroll: number;
  /** Why the latest update failed. The sessions from before are kept. */
  error?: string;
  notice?: string;
  updatedAt?: number;
}

export type Action = "quit" | "refresh" | "suspend";

export const initialState = (): State => ({ sessions: [], loaded: false, view: "list", top: 0, scroll: 0 });

export const visible = (state: State) =>
  state.filter ? state.sessions.filter((session) => session.status === state.filter) : state.sessions;

export const selectedIndex = (state: State) =>
  Math.max(
    0,
    visible(state).findIndex((session) => session.key === state.selected),
  );

/** Keeps the selection on the same session. If it is gone, selects whatever took its place. */
function reselect(before: State, after: State): State {
  const rows = visible(after);
  if (rows.some((session) => session.key === after.selected)) return after;
  const selected = rows[Math.min(selectedIndex(before), rows.length - 1)]?.key;
  return { ...after, selected, view: after.view === "detail" ? "list" : after.view };
}

export function withSessions(state: State, sessions: Session[], now: number): State {
  const sorted = [...sessions].sort(compareSessions);
  return reselect(state, { ...state, sessions: sorted, loaded: true, error: undefined, updatedAt: now });
}

const STEPS: Record<string, -1 | 1> = { up: -1, k: -1, down: 1, j: 1 };
const PAGES: Record<string, -1 | 1> = { pageup: -1, pagedown: 1 };

function move(state: State, by: number): State {
  if (state.view === "help") return state;
  if (state.view === "detail") return { ...state, scroll: Math.max(0, state.scroll + by) };
  const rows = visible(state);
  const index = Math.max(0, Math.min(selectedIndex(state) + by, rows.length - 1));
  return { ...state, selected: rows[index]?.key };
}

/** `0` shows every status; `1` to `5` show one, in the order sessions are listed. */
function filterTo(state: State, digit: number): State {
  const next: State = { ...state, filter: STATUSES[digit - 1], view: "list", top: 0 };
  return reselect(next, next);
}

function navigate(state: State, key: string, page: number): State {
  if (key === "?") return { ...state, view: state.view === "help" ? "list" : "help" };
  if (key === "escape") return { ...state, view: "list" };
  if (key === "enter") {
    const opens = state.view === "list" && visible(state).length > 0;
    return opens ? { ...state, view: "detail", scroll: 0 } : state;
  }
  if (/^[0-5]$/.test(key)) return filterTo(state, Number(key));
  const step = STEPS[key] ?? (PAGES[key] ?? 0) * page;
  return step ? move(state, step) : state;
}

/** `page` is how many rows the view shows at once. */
export function press(state: State, key: string, page: number): { state: State; action?: Action } {
  if (key === "q" || key === "ctrl-c") return { state, action: "quit" };
  if (key === "ctrl-z") return { state, action: "suspend" };
  if (key === "r") return { state, action: "refresh" };
  return { state: navigate(state, key, page) };
}
