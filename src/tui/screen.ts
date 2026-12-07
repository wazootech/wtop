// The whole screen as lines that never exceed the terminal. No input or output happens here.
import { plain } from "@/output/text.ts";
import { wrap } from "@/output/width.ts";
import { folderList, footer, header, HELP, isFiltering, NOTHING_MATCHES } from "./bars.ts";
import { board, firstLine } from "./board.ts";
import { fit, type Line } from "./lines.ts";
import { cursorIndex, type State, stops } from "./state.ts";

export const MIN_COLUMNS = 30;
const MIN_ROWS = 5;

export interface Size {
  columns: number;
  rows: number;
}

export interface Screen {
  lines: Line[];
  /** The state with its scroll position kept inside what can be shown. */
  state: State;
  /** Lines the board shows at once. */
  page: number;
}

function body(state: State, size: Size, room: number, now: number) {
  if (state.help) return { lines: HELP.slice(0, room).map((text) => [{ text }]), state, hidden: "" };
  if (!state.loaded) return { lines: [], state, hidden: "" };
  if (state.picking !== undefined) return { lines: folderList(state, room), state, hidden: "" };
  const all = board(state, size.columns, now);
  if (isFiltering(state) && !all.some(({ stop }) => stop.startsWith("s:")))
    all.unshift({ line: NOTHING_MATCHES, stop: "" });
  const cursor = stops(state)[cursorIndex(state)] ?? "";
  const top = firstLine(all, cursor, state.top, room);
  const lines = all.slice(top, top + room).map(({ line }) => line);
  const below = Math.max(0, all.length - top - room);
  const hidden = [top && `${top} above`, below && `${below} below`].filter(Boolean).join(", ");
  return { lines, state: { ...state, top }, hidden };
}

export function screen(state: State, size: Size, now: number): Screen {
  if (size.columns < MIN_COLUMNS || size.rows < MIN_ROWS) {
    return { lines: [fit([{ text: "terminal too small" }], size.columns)].slice(0, size.rows), state, page: 1 };
  }
  // A question is shown in full, over as many lines as it needs, so the command it asks about is never cut.
  const question = state.confirm && wrap(plain(state.confirm), size.columns).slice(2 - size.rows);
  const bottomRows = question ? question.length : 1;
  const room = size.rows - 1 - bottomRows;
  const content = body(state, size, room, now);
  const bottom = question
    ? question.map((text) => [{ text, tone: "strong" as const }])
    : [footer(state, content.hidden, size.columns)];
  const blank = Array.from({ length: Math.max(0, room - content.lines.length) }, (): Line => []);
  const lines = [header(state, size.columns), ...content.lines, ...blank, ...bottom].map((l) => fit(l, size.columns));
  return { lines, state: content.state, page: Math.max(1, room) };
}
