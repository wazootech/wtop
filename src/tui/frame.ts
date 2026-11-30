// Draws the state as lines of text that never exceed the terminal. No input or output happens here.
import { STATUSES } from "@/core/session.ts";
import { describe } from "@/output/detail.ts";
import { plain, type Style } from "@/output/text.ts";
import { cut, width, wrap } from "@/output/width.ts";
import { fitColumns, headings, MIN_COLUMNS, row } from "./list.ts";
import { selectedIndex, type State, visible } from "./state.ts";

const MIN_ROWS = 5;
const HINTS = "q quit  j/k move  enter details  1-5 filter  0 all  ? help";
const DETAIL_HINTS = "esc back  j/k scroll  q quit";
const HELP = [
  "q, Ctrl-C      quit",
  "j, k, arrows   move or scroll",
  "PgUp, PgDn     move a page",
  "Enter          details of the selected session",
  "Esc            back to the list",
  "1-5            show one status: needs, working, recent, parked, done",
  "0              show every status",
  "r              refresh now",
  "?              show or hide this help",
];

export interface Size {
  columns: number;
  rows: number;
}

export interface Frame {
  lines: string[];
  /** The state with its scroll positions kept inside what can be shown. */
  state: State;
  /** Rows available to the list or the detail text. */
  page: number;
}

/** The fullest header that fits. Narrow terminals lose empty counts, then all counts, before anything is cut. */
function header(state: State, columns: number): string {
  if (!state.loaded) return "wtop   loading…";
  const counts = STATUSES.map((status) => ({
    status,
    count: state.sessions.filter((session) => session.status === status).length,
  }));
  const total = `${state.sessions.length} session${state.sessions.length === 1 ? "" : "s"}`;
  const showing = state.filter ? `   showing ${state.filter}` : "";
  const at = new Date(state.updatedAt ?? 0).toLocaleTimeString("en-GB");
  const line = (listed: typeof counts) => {
    const detail = listed.map(({ status, count }) => `${count} ${status}`).join(", ");
    return `wtop   ${total}${detail ? `: ${detail}` : ""}${showing}   updated ${at}`;
  };
  const choices = [line(counts), line(counts.filter(({ count }) => count)), line([])];
  return choices.find((choice) => width(choice) <= columns) ?? `wtop${showing}   updated ${at}`;
}

function footer(state: State, hints: string): string {
  if (state.error) return `not updating: ${plain(state.error)}`;
  return state.notice ? plain(state.notice) : hints;
}

/** Keeps the selected row on screen while moving the list as little as possible. */
function listBody(state: State, size: Size, style: Style) {
  const rows = visible(state);
  const page = size.rows - 3; // header, column headings, footer
  const index = selectedIndex(state);
  const lowest = Math.max(0, index - page + 1);
  const top = Math.max(0, Math.min(Math.max(state.top, lowest), index, rows.length - page));
  const columns = fitColumns(size.columns, rows);
  const body = rows.slice(top, top + page).map((s, i) => row(s, top + i === index, columns, style));
  if (state.loaded && !rows.length) body.push("  No sessions to show.");
  const below = Math.max(0, rows.length - top - page);
  const hidden = top || below ? `${top} above, ${below} below   ` : "";
  return { lines: [headings(columns), ...body], page, state: { ...state, top }, hints: `${hidden}${HINTS}` };
}

function detailBody(state: State, size: Size, style: Style) {
  const session = visible(state)[selectedIndex(state)];
  const text = session ? describe(session, style.now).flatMap((line) => wrap(line, size.columns)) : [];
  const page = size.rows - 2; // header and footer
  const scroll = Math.max(0, Math.min(state.scroll, text.length - page));
  return { lines: text.slice(scroll, scroll + page), page, state: { ...state, scroll }, hints: DETAIL_HINTS };
}

function body(state: State, size: Size, style: Style) {
  if (state.view === "detail") return detailBody(state, size, style);
  if (state.view === "list") return listBody(state, size, style);
  const page = size.rows - 2;
  return { lines: HELP.slice(0, page), page, state, hints: "esc back  q quit" };
}

export function render(state: State, size: Size, style: Style): Frame {
  if (size.columns < MIN_COLUMNS || size.rows < MIN_ROWS) {
    const message = cut("terminal too small", size.columns);
    return { lines: [message].slice(0, size.rows), state, page: 1 };
  }
  const content = body(state, size, style);
  // Rows are already fitted, and may hold color codes that must not be cut.
  const lines = state.view === "list" ? content.lines : content.lines.map((line) => cut(line, size.columns));
  const blank = Array<string>(Math.max(0, size.rows - 2 - lines.length)).fill("");
  const top = cut(header(content.state, size.columns), size.columns);
  const bottom = cut(footer(content.state, content.hints), size.columns);
  return { lines: [top, ...lines, ...blank, bottom], state: content.state, page: Math.max(1, content.page) };
}
