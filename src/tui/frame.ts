// Draws the state as lines of text that never exceed the terminal. No input or output happens here.
import { STATUSES } from "@/core/session.ts";
import { describe } from "@/output/detail.ts";
import { plain, type Style } from "@/output/text.ts";
import { cut, width, wrap } from "@/output/width.ts";
import { listBody } from "./body.ts";
import { MIN_COLUMNS } from "./list.ts";
import { selectedIndex, type State, visible } from "./state.ts";

const MIN_ROWS = 5;
const hints = (digits: string) => `q quit  j/k move  enter details  ${digits}  0 all  ? help`;
const DETAIL_HINTS = "esc back  j/k scroll  q quit";
const HELP = [
  "q, Ctrl-C      quit",
  "j, k, arrows   move or scroll",
  "PgUp, PgDn     move a page",
  "Enter          details of the selected session",
  "Esc            back to the list",
  "1-9            show one panel; by default needs, working, recent, parked, done",
  "0              show every panel",
  "r              refresh now",
  "o              open the selected session in a new terminal, after asking",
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
  const panel = state.filter ? state.layout?.panels[state.filter - 1] : undefined;
  const showing = panel ? `   showing ${panel.status ?? plain(panel.name)}` : "";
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

function detailBody(state: State, size: Size, style: Style) {
  const session = visible(state)[selectedIndex(state)];
  const text = session ? describe(session, style.now).flatMap((line) => wrap(line, size.columns)) : [];
  const page = size.rows - 2; // header and footer
  const scroll = Math.max(0, Math.min(state.scroll, text.length - page));
  return { lines: text.slice(scroll, scroll + page), page, state: { ...state, scroll }, hints: DETAIL_HINTS };
}

function body(state: State, size: Size, style: Style) {
  if (state.view === "detail") return detailBody(state, size, style);
  if (state.view === "list") {
    const list = listBody(state, size, style);
    return { ...list, hints: `${list.hidden}${hints(state.layout?.custom ? "1-9 panel" : "1-5 filter")}` };
  }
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
  const top = cut(header(content.state, size.columns), size.columns);
  // A question is shown in full, over as many lines as it needs, so the command it asks about is never cut.
  const question = content.state.confirm && wrap(plain(content.state.confirm), size.columns).slice(1 - size.rows);
  const bottom = question || [cut(footer(content.state, content.hints), size.columns)];
  const room = size.rows - 1 - bottom.length;
  const blank = Array<string>(Math.max(0, room - lines.length)).fill("");
  const all = [top, ...lines.slice(0, room), ...blank, ...bottom];
  return { lines: all, state: content.state, page: Math.max(1, content.page) };
}
