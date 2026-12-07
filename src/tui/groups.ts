// The live view's groups, the same as the web view's: one per status by default, or the config's panels, then Closed.
import type { ClosedSession } from "@/core/closed.ts";
import type { Panel } from "@/core/layout.ts";
import type { Session, Status } from "@/core/session.ts";
import { closedMatches, sessionMatches } from "./filters.ts";
import type { Tone } from "./lines.ts";
import type { State } from "./state.ts";

/** How a group looks. Each mark has its own shape, so groups can be told apart without color. */
export interface Look {
  name: string;
  mark?: string;
  tone: Tone;
  hint?: string;
  empty: string;
  /** Whether the group starts open. */
  open: boolean;
}

export const LOOKS: Record<Status | "closed", Look> = {
  needs: {
    name: "Needs you",
    mark: "◆",
    tone: "needs",
    hint: "oldest first",
    empty: "No session is waiting on you.",
    open: true,
  },
  working: { name: "Working", mark: "◐", tone: "working", empty: "No session is running a turn.", open: true },
  recent: {
    name: "Recent",
    mark: "●",
    tone: "plain",
    hint: "idle, active in the last day",
    empty: "No session went idle in the last day.",
    open: true,
  },
  parked: {
    name: "Parked",
    mark: "○",
    tone: "muted",
    hint: "idle for over a day",
    empty: "No session has been idle for over a day.",
    open: false,
  },
  done: { name: "Done", mark: "✓", tone: "muted", empty: "No background session has finished.", open: false },
  closed: {
    name: "Closed",
    mark: "◌",
    tone: "muted",
    hint: "last 30 days, resume in a terminal",
    empty: "No session was closed in the last 30 days.",
    open: false,
  },
};

export interface Group extends Look {
  /** `needs` and the other statuses, `p1` and so on for custom panels, or `closed`. */
  id: string;
  /** The key that shows only this group, counted from 1. Closed has none. */
  number?: number;
  sessions: Session[];
  closed: ClosedSession[];
}

function panelLook(panel: Panel): Look {
  if (panel.status) return LOOKS[panel.status];
  return { name: panel.name, tone: "plain", empty: "No session matches this panel.", open: !panel.collapsed };
}

export function groups(state: State): Group[] {
  const byKey = new Map(state.sessions.map((session) => [session.key, session]));
  const panels = (state.layout?.panels ?? []).map((panel, index): Group => {
    const look = panelLook(panel);
    const id = panel.status ?? `p${index + 1}`;
    const sessions = panel.keys.flatMap((key) => byKey.get(key) ?? []).filter((s) => sessionMatches(s, state.filters));
    return { ...look, id, number: index + 1, sessions, closed: [], open: state.groups[id] ?? look.open };
  });
  if (state.filter) return panels.filter((group) => group.number === state.filter).map((g) => ({ ...g, open: true }));
  const closed = LOOKS.closed;
  const open = state.groups.closed ?? closed.open;
  const shown = state.closed.filter((session) => closedMatches(session, state.filters));
  return [...panels, { ...closed, id: "closed", sessions: [], closed: shown, open }];
}

/** How many rows a group has. */
export const size = (group: Group) => group.sessions.length + group.closed.length;
