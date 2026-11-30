// The list of the live view: session rows, under panel headings when the panels are custom.
import type { Session } from "@/core/session.ts";
import { plain, type Style } from "@/output/text.ts";
import { cut } from "@/output/width.ts";
import { fitColumns, headings, row } from "./list.ts";
import { selectedIndex, type Section, sections, type State, visible } from "./state.ts";

type Line = { heading: string } | { session: Session };

function heading({ panel, number, sessions, open }: Section): string {
  const hidden = open ? "" : `   hidden, press ${number}`;
  const key = number <= 9 ? `[${number}] ` : "";
  return `${key}${plain(panel.name)} (${sessions.length})${hidden}`;
}

function lines(state: State): Line[] {
  return sections(state).flatMap((section) => {
    const rows = section.open ? section.sessions.map((session) => ({ session })) : [];
    return state.layout?.custom ? [{ heading: heading(section) }, ...rows] : rows;
  });
}

/** Keeps the selected row on screen, with its heading when it starts a panel, and moves as little as possible. */
function firstLine(state: State, all: Line[], page: number): number {
  const selected = visible(state)[selectedIndex(state)];
  const at = Math.max(
    0,
    all.findIndex((line) => "session" in line && line.session === selected),
  );
  const above = all[at - 1];
  const highest = above && "heading" in above ? at - 1 : at;
  const lowest = Math.max(0, at - page + 1);
  return Math.max(0, Math.min(Math.max(state.top, lowest), highest, all.length - page));
}

const count = (part: Line[]) => part.filter((line) => "session" in line).length;

export function listBody(state: State, size: { columns: number; rows: number }, style: Style) {
  const page = size.rows - 3; // header, column headings, footer
  const all = lines(state);
  const top = firstLine(state, all, page);
  const columns = fitColumns(size.columns, visible(state));
  const selected = visible(state)[selectedIndex(state)];
  const body = all.slice(top, top + page).map((line) => {
    if ("session" in line) return row(line.session, line.session === selected, columns, style);
    const text = cut(line.heading, size.columns);
    return style.color ? `\u001b[1m${text}\u001b[0m` : text;
  });
  if (state.loaded && !all.length) body.push("  No sessions to show.");
  const [before, after] = [count(all.slice(0, top)), count(all.slice(top + page))];
  const hidden = before || after ? `${before} above, ${after} below   ` : "";
  return { lines: [headings(columns), ...body], page, state: { ...state, top }, hidden };
}
