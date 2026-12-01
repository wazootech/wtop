// What the live view is showing, and how keys and new data change it. No input or output happens here.
import { defaultLayout, type Layout, type Panel } from "@/core/layout.ts";
import { compareSessions, type Session } from "@/core/session.ts";

export interface State {
  sessions: Session[];
  layout?: Layout;
  loaded: boolean;
  /** Key of the selected session, so the selection follows it when rows reorder. */
  selected?: string;
  /** The one panel being shown, counted from 1. */
  filter?: number;
  view: "list" | "detail" | "help";
  /** First list line shown. */
  top: number;
  /** First detail line shown. */
  scroll: number;
  /** Why the latest update failed. The sessions from before are kept. */
  error?: string;
  notice?: string;
  /** A question waiting for `y`, such as whether to open a session. Any other key answers no. */
  confirm?: string;
  updatedAt?: number;
}

export type Action = "quit" | "refresh" | "suspend" | "open" | "confirm" | "cancel";

export const initialState = (): State => ({ sessions: [], loaded: false, view: "list", top: 0, scroll: 0 });

export interface Section {
  panel: Panel;
  /** The panel's position, counted from 1. */
  number: number;
  sessions: Session[];
  /** False for a collapsed custom panel that has not been chosen. */
  open: boolean;
}

export function sections(state: State): Section[] {
  const byKey = new Map(state.sessions.map((session) => [session.key, session]));
  const all = (state.layout?.panels ?? []).map((panel, index) => ({
    panel,
    number: index + 1,
    sessions: panel.keys.flatMap((key) => byKey.get(key) ?? []),
    open: !state.layout?.custom || !panel.collapsed || state.filter === index + 1,
  }));
  return state.filter ? all.filter((section) => section.number === state.filter) : all;
}

/** The sessions that have a row, in the order of the rows. */
export const visible = (state: State) => sections(state).flatMap((section) => (section.open ? section.sessions : []));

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

export function withSessions(state: State, sessions: Session[], now: number, layout?: Layout): State {
  const sorted = [...sessions].sort(compareSessions);
  const next = { ...state, sessions: sorted, layout: layout ?? defaultLayout(sorted), loaded: true };
  // A panel chosen by number may be gone after the config changes.
  const filter = state.filter && state.filter <= next.layout.panels.length ? state.filter : undefined;
  return reselect(state, { ...next, filter, error: undefined, updatedAt: now });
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

/** `0` shows every panel; another digit shows the panel in that position. */
function filterTo(state: State, digit: number): State {
  if (digit > (state.layout?.panels.length ?? 0)) return state;
  const next: State = { ...state, filter: digit || undefined, view: "list", top: 0 };
  return reselect(next, next);
}

function navigate(state: State, key: string, page: number): State {
  if (key === "?") return { ...state, view: state.view === "help" ? "list" : "help" };
  if (key === "escape") return { ...state, view: "list" };
  if (key === "enter") {
    const opens = state.view === "list" && visible(state).length > 0;
    return opens ? { ...state, view: "detail", scroll: 0 } : state;
  }
  if (/^[0-9]$/.test(key)) return filterTo(state, Number(key));
  const step = STEPS[key] ?? (PAGES[key] ?? 0) * page;
  return step ? move(state, step) : state;
}

/** `page` is how many rows the view shows at once. */
export function press(state: State, key: string, page: number): { state: State; action?: Action } {
  if (key === "ctrl-c") return { state, action: "quit" };
  if (state.confirm) return { state: { ...state, confirm: undefined }, action: key === "y" ? "confirm" : "cancel" };
  if (key === "q") return { state, action: "quit" };
  if (key === "ctrl-z") return { state, action: "suspend" };
  if (key === "r") return { state, action: "refresh" };
  if (key === "o" && state.view !== "help") return { state, action: "open" };
  return { state: navigate(state, key, page) };
}
