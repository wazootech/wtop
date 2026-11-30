// Which panel each session belongs in. The default is one panel per status; a config file can replace them.
import { compareSessions, type Session, type Status, STATUSES } from "./session.ts";

export interface PanelSpec {
  name: string;
  /** A jq filter over a session record. The session belongs in the panel when it is true. */
  where: string;
  /** A jq expression to sort by, ascending. */
  sort?: string;
  reverse?: boolean;
  collapsed?: boolean;
}

export interface Panel {
  name: string;
  collapsed: boolean;
  /** Session keys, in the order shown. */
  keys: string[];
  /** Set on the default panels, which each show one status. */
  status?: Status;
}

export interface Layout {
  custom: boolean;
  panels: Panel[];
  /** Why custom panels could not be used, when the default ones stand in for them. */
  error?: string;
}

/** Where sessions that match no custom panel go, so that nothing disappears. */
export const REST = "Everything else";

const NAMES: Record<Status, string> = {
  needs: "Needs you",
  working: "Working",
  recent: "Recent",
  parked: "Parked",
  done: "Done",
};

export function defaultLayout(sessions: Session[]): Layout {
  const sorted = [...sessions].sort(compareSessions);
  const panels = STATUSES.map((status) => ({
    name: NAMES[status],
    status,
    collapsed: status === "parked" || status === "done",
    keys: sorted.filter((session) => session.status === status).map((session) => session.key),
  }));
  return { custom: false, panels };
}

/** `matched` holds each panel's session keys in its order. The first panel that matches a session keeps it. */
export function customLayout(specs: PanelSpec[], matched: string[][], sessions: Session[]): Layout {
  const taken = new Set<string>();
  const panels: Panel[] = specs.map((spec, index) => {
    const keys = (matched[index] ?? []).filter((key) => !taken.has(key) && Boolean(taken.add(key)));
    return { name: spec.name, collapsed: spec.collapsed ?? false, keys };
  });
  const rest = [...sessions].sort(compareSessions).filter((session) => !taken.has(session.key));
  if (rest.length) panels.push({ name: REST, collapsed: false, keys: rest.map((session) => session.key) });
  return { custom: true, panels };
}
