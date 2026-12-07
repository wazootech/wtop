// Every line of the board, top to bottom: group headings, rows, and the text of open rows.
import { plain } from "@/output/text.ts";
import { filtering } from "./filters.ts";
import { type Group, groups, size } from "./groups.ts";
import { fit, type Line } from "./lines.ts";
import { closedLines, type Columns, fitColumns, sessionLines } from "./rows.ts";
import { cursorIndex, type State, stops } from "./state.ts";

export interface BoardLine {
  line: Line;
  /** The heading or row this line belongs to, as in `State.cursor`. */
  stop: string;
}

function heading(group: Group, cursor: boolean, columns: number): Line {
  const line: Line = [
    { text: cursor ? "› " : "  ", tone: "needs" },
    { text: group.open ? "▾ " : "▸ ", tone: "muted" },
  ];
  if (group.mark) line.push({ text: `${group.mark} `, tone: group.tone });
  const key = group.number && group.number <= 9 && !group.mark ? `[${group.number}] ` : "";
  line.push({ text: `${key}${plain(group.name)} (${size(group)})`, tone: "heading" });
  if (group.hint) line.push({ text: `  ${group.hint}`, tone: "muted" });
  return fit(line, columns);
}

function rows(group: Group, state: State, columns: Columns, at: string, now: number): BoardLine[] {
  const comfortable = state.density === "comfortable";
  const place = (key: string) => ({
    columns,
    now,
    comfortable,
    cursor: at === `s:${key}`,
    open: state.open.includes(key),
  });
  const lines = [
    ...group.sessions.map((session) => ({ key: session.key, lines: sessionLines(session, group, place(session.key)) })),
    ...group.closed.map((session) => ({ key: session.key, lines: closedLines(session, place(session.key)) })),
  ];
  return lines.flatMap(({ key, lines: all }) => all.map((line) => ({ line, stop: `s:${key}` })));
}

export function board(state: State, total: number, now: number): BoardLine[] {
  const shown = groups(state);
  const at = stops(state)[cursorIndex(state)] ?? "";
  const folders = shown.flatMap((group) => [...group.sessions, ...group.closed].map((s) => s.folder));
  const columns = fitColumns(total, folders, Boolean(state.layout?.custom), state.density === "comfortable");
  return shown.flatMap((group) => {
    const stop = `g:${group.id}`;
    const top = { line: heading(group, at === stop, total), stop };
    if (!group.open) return [top];
    // While filtering, an empty group keeps its heading and count but says nothing, as on the web.
    const quiet = size(group) || filtering(state.filters);
    const empty = quiet ? [] : [{ line: fit([{ text: `      ${group.empty}`, tone: "muted" }], total), stop }];
    return [top, ...rows(group, state, columns, at, now), ...empty];
  });
}

/**
 * The first board line to show, so the cursor's line is on screen with as much of its open row as fits, moving as
 * little as possible from `top`.
 */
export function firstLine(all: BoardLine[], cursor: string, top: number, page: number): number {
  const first = Math.max(
    0,
    all.findIndex((line) => line.stop === cursor),
  );
  let last = first;
  while (all[last + 1]?.stop === cursor) last++;
  const lowest = Math.max(0, Math.min(last, first + page - 1) - page + 1);
  return Math.max(0, Math.min(Math.max(top, lowest), first, Math.max(0, all.length - page)));
}
