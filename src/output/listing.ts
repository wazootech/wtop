// What `wtop ls` prints, with or without custom panels.
import type { Layout, Panel } from "@/core/layout.ts";
import type { Session } from "@/core/session.ts";
import { toRecord } from "./json.ts";
import { plain, type Style, table } from "./text.ts";

export interface Listing {
  sessions: Session[];
  layout: Layout;
  /** Show only this panel. */
  only?: Panel;
}

/** The panels to print, each with its sessions. Default panels print as one list, in the usual order. */
function grouped({ sessions, layout, only }: Listing) {
  const byKey = new Map(sessions.map((session) => [session.key, session]));
  return (only ? [only] : layout.panels).map((panel) => ({
    panel,
    sessions: panel.keys.flatMap((key) => byKey.get(key) ?? []),
  }));
}

export function jsonLines(listing: Listing, full: boolean): string[] {
  const named = listing.layout.custom || Boolean(listing.only);
  return grouped(listing).flatMap(({ panel, sessions }) =>
    sessions.map((session) => {
      return JSON.stringify({ ...toRecord(session, full), panel: named ? panel.name : undefined });
    }),
  );
}

/**
 * In a terminal, custom panels get headings, and a collapsed one shows only its heading unless it was asked for.
 * Piped output always has every row, so scripts see everything.
 */
export function textLines(listing: Listing, style: Style): string[] {
  const groups = grouped(listing);
  const rows = table(
    groups.flatMap((group) => group.sessions),
    style,
  );
  if (!style.tty || !listing.layout.custom) return rows;
  const [header = "", ...body] = rows;
  let next = 0;
  return [
    header,
    ...groups.flatMap(({ panel, sessions }) => {
      const own = body.slice(next, (next += sessions.length));
      const hidden = panel.collapsed && !listing.only;
      const heading = `${plain(panel.name)} (${sessions.length})${hidden ? "   hidden, use --panel" : ""}`;
      return [heading, ...(hidden ? [] : own)];
    }),
  ];
}
