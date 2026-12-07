// The whole screen as lines that never exceed the terminal. No input or output happens here.
import { plain } from "@/output/text.ts";
import { width, wrap } from "@/output/width.ts";
import { board, firstLine } from "./board.ts";
import { fit, type Line } from "./lines.ts";
import { cursorIndex, type State, stops } from "./state.ts";

export const MIN_COLUMNS = 30;
const MIN_ROWS = 5;
const HINTS = "j/k move  enter open  o open in terminal  1-9 panel  0 all  ? help  q quit";
const HELP = [
  "q, Ctrl-C      quit",
  "j, k, arrows   move between headings and rows",
  "PgUp, PgDn     move a page",
  "Enter, Space   open or close the heading or row",
  "l, right       open    h, left, Esc   close",
  "1-9            show one panel; by default needs, working, recent, parked, done",
  "0              show every panel",
  "r              refresh now",
  "o              open the selected session in a new terminal, after asking",
  "Ctrl-Z         suspend",
  "?              show or hide this help",
];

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

/** The fullest header that fits: the count of sessions waiting on you goes last. */
function header(state: State, columns: number): Line {
  const title = { text: "wtop", tone: "heading" } as const;
  if (!state.loaded) return [title, { text: "   loading…", tone: "muted" }];
  const total = `${state.sessions.length} session${state.sessions.length === 1 ? "" : "s"}`;
  const waiting = state.sessions.filter((session) => session.status === "needs").length;
  const panel = state.filter ? state.layout?.panels[state.filter - 1] : undefined;
  const at = `updated ${new Date(state.updatedAt ?? 0).toLocaleTimeString("en-GB")}`;
  const choices = [
    [total, waiting && `${waiting} need${waiting === 1 ? "s" : ""} you`, panel && `showing ${plain(panel.name)}`, at],
    [total, panel && `showing ${plain(panel.name)}`, at],
    [panel && `showing ${plain(panel.name)}`, at],
  ].map((parts) => `   ${parts.filter(Boolean).join(" · ")}`);
  const text = choices.find((choice) => width(choice) + 4 <= columns) ?? choices.at(-1)!;
  return fit([title, { text, tone: "muted" }], columns);
}

function footer(state: State, hidden: string): Line {
  if (state.error) return [{ text: `not updating: ${plain(state.error)}`, tone: "error" }];
  if (state.notice) return [{ text: plain(state.notice) }];
  if (state.layout?.error) return [{ text: `Using the default panels. ${plain(state.layout.error)}`, tone: "error" }];
  return [{ text: `${hidden && `${hidden}   `}${HINTS}`, tone: "muted" }];
}

function body(state: State, size: Size, room: number, now: number) {
  if (state.help) return { lines: HELP.slice(0, room).map((text) => [{ text }]), state, hidden: "" };
  if (!state.loaded) return { lines: [], state, hidden: "" };
  const all = board(state, size.columns, now);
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
    : [footer(state, content.hidden)];
  const blank = Array.from({ length: Math.max(0, room - content.lines.length) }, (): Line => []);
  const lines = [header(state, size.columns), ...content.lines, ...blank, ...bottom].map((l) => fit(l, size.columns));
  return { lines, state: content.state, page: Math.max(1, room) };
}
