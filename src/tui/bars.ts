// The lines around the board: the header, the footer with the search field, the help, and the folder list.
import { plain } from "@/output/text.ts";
import { width } from "@/output/width.ts";
import { filtering } from "./filters.ts";
import { fit, type Line } from "./lines.ts";
import { folderChoices } from "./search.ts";
import type { State } from "./state.ts";

const HINTS = "j/k move  enter open  1-9 panel  / search  f folder  o open  s send  ? help  q quit";
export const HELP = [
  "q, Ctrl-C      quit",
  "j, k, arrows   move between headings and rows",
  "PgUp, PgDn     move a page",
  "Enter, Space   open or close the heading or row",
  "l, right       open    h, left, Esc   close",
  "/              search; Enter keeps it, Esc clears it",
  "f              show one folder",
  "v              compact or comfortable rows",
  "1-9            show one panel; by default needs, working, recent, parked, done",
  "0              show everything: every panel, no search or folder",
  "r              refresh now",
  "o              open the selected session in a new terminal, after asking",
  "s              write to a done or closed session (wtop --send); Enter shows the command, y sends",
  "Ctrl-Z         suspend",
  "?              show or hide this help",
];

/** What the board is narrowed to, for the header. */
function narrowed(state: State): string[] {
  const panel = state.filter ? state.layout?.panels[state.filter - 1] : undefined;
  const { query, folder } = state.filters;
  return [
    panel ? `showing ${plain(panel.name)}` : "",
    query.trim() && !state.searching ? `search "${plain(query)}"` : "",
    folder !== undefined ? `folder ${plain(folder)}` : "",
  ].filter(Boolean);
}

/** The fullest header that fits: the count of sessions waiting on you goes first, then the total. */
export function header(state: State, columns: number): Line {
  const title = { text: "wtop", tone: "heading" } as const;
  if (!state.loaded) return [title, { text: "   loading…", tone: "muted" }];
  const total = `${state.sessions.length} session${state.sessions.length === 1 ? "" : "s"}`;
  const waiting = state.sessions.filter((session) => session.status === "needs").length;
  const at = `updated ${new Date(state.updatedAt ?? 0).toLocaleTimeString("en-GB")}`;
  const only = narrowed(state);
  const choices = [
    [total, waiting ? `${waiting} need${waiting === 1 ? "s" : ""} you` : "", ...only, at],
    [total, ...only, at],
    [...only, at],
  ].map((parts) => `   ${parts.filter(Boolean).join(" · ")}`);
  const text = choices.find((choice) => width(choice) + 4 <= columns) ?? choices.at(-1)!;
  return fit([title, { text, tone: "muted" }], columns);
}

/** The end of the text that fits in `room` columns, so the end being typed stays in view. */
function tail(text: string, room: number): string {
  if (width(text) <= room) return text;
  const kept: string[] = [];
  for (const part of Array.from(new Intl.Segmenter().segment(text), (p) => p.segment).reverse()) {
    if (width(`…${part}${kept.join("")}`) > room) break;
    kept.unshift(part);
  }
  return `…${kept.join("")}`;
}

function messageField(state: State, columns: number): Line {
  const draft = plain(state.drafts[state.writing ?? ""] ?? "");
  const hint = columns >= 70 ? "   Enter shows the command, Esc keeps the draft" : "";
  const room = Math.max(1, columns - width("Message: ▏") - width(hint));
  return [
    { text: "Message: ", tone: "needs" },
    { text: tail(draft, room) },
    { text: "▏", tone: "needs" },
    { text: hint, tone: "muted" },
  ];
}

export function footer(state: State, hidden: string, columns: number): Line {
  if (state.writing !== undefined) return messageField(state, columns);
  if (state.searching) {
    const query = plain(state.filters.query);
    return [
      { text: "/", tone: "needs" },
      { text: query },
      { text: "▏", tone: "needs" },
      { text: "   Enter keeps, Esc clears", tone: "muted" },
    ];
  }
  if (state.picking !== undefined) return [{ text: "j/k choose  Enter show  Esc cancel", tone: "muted" }];
  if (state.error) return [{ text: `not updating: ${plain(state.error)}`, tone: "error" }];
  if (state.notice) return [{ text: plain(state.notice) }];
  if (state.layout?.error) return [{ text: `Using the default panels. ${plain(state.layout.error)}`, tone: "error" }];
  return [{ text: `${hidden && `${hidden}   `}${HINTS}`, tone: "muted" }];
}

/** The folder list, scrolled to keep the highlighted folder on screen. */
export function folderList(state: State, room: number): Line[] {
  const choices = folderChoices(state);
  const at = state.picking ?? 0;
  const top = Math.max(0, Math.min(at - room + 2, choices.length - room + 1));
  const lines: Line[] = [[{ text: "Show one folder:", tone: "heading" }]];
  for (const [index, choice] of choices.entries()) {
    const label = choice ? plain(choice) : "All folders";
    lines.push([
      { text: index === at ? "› " : "  ", tone: "needs" },
      { text: label, tone: index === at ? "strong" : undefined },
    ]);
  }
  return [lines[0]!, ...lines.slice(1 + top, top + room)];
}

/** Said when the search and folder filter hide every session. */
export const NOTHING_MATCHES: Line = [{ text: "  No session matches the search and folder filter.", tone: "muted" }];

export const isFiltering = (state: State) => filtering(state.filters);
