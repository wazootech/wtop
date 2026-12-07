// One session as lines: its row, and when it is open, its text, facts, and links, like an opened row on the web.
import type { ClosedSession } from "@/core/closed.ts";
import type { Session } from "@/core/session.ts";
import { plain } from "@/output/text.ts";
import { width, wrap } from "@/output/width.ts";
import type { Group } from "./groups.ts";
import { fill, fit, type Line, safe, type Span } from "./lines.ts";
import { blocks, facts, headline, rowAge } from "./summary.ts";

const AGE = 11; // "waiting 59m"
const FOLDER_MAX = 16;
const INDENT = 6; // cursor, a step in from the heading, and the open marker
const LABEL = 18; // "Your last message" and a gap

/** How wide each part of a row is. 0 leaves a part out. */
export interface Columns {
  total: number;
  /** A mark and status word before the title, for custom panels, which mix statuses. */
  state: number;
  title: number;
  headline: number;
  folder: number;
}

/** `comfortable` gives the headline a line of its own, so the title takes the room it had. */
export function fitColumns(total: number, folders: string[], custom: boolean, comfortable = false): Columns {
  const state = custom ? 10 : 0;
  let folder = Math.min(FOLDER_MAX, Math.max(6, ...folders.map((f) => width(plain(f)))));
  let rest = total - INDENT - state - AGE - 1 - (folder + 2);
  if (rest < 12) [rest, folder] = [rest + folder + 2, 0];
  if (rest < 40 || comfortable) return { total, state, title: Math.max(1, rest), headline: 0, folder };
  const title = Math.min(32, Math.floor(rest * 0.4));
  return { total, state, title, headline: rest - title - 2, folder };
}

export interface Place {
  columns: Columns;
  cursor: boolean;
  open: boolean;
  now: number;
  /** Put the headline on a line of its own under the row. */
  comfortable?: boolean;
}

/** The row, and in comfortable rows its headline on the next line, under the title. */
function rowLines(place: Place, top: Line, headline: Line): Line[] {
  if (!place.comfortable || place.open || !headline.length) return [top];
  return [top, fit([{ text: " ".repeat(INDENT) }, ...headline], place.columns.total)];
}

function row(place: Place, title: string, state: Span[], line: Line, folder: string, since: string): Line {
  const { columns, cursor, open } = place;
  const parts: Line = [
    { text: cursor ? "›   " : "    ", tone: "needs" },
    { text: open ? "▾ " : "▸ ", tone: "muted" },
  ];
  if (columns.state) parts.push(...fill(state, columns.state));
  parts.push(...fill([safe(title, cursor ? "heading" : "strong")], columns.title));
  if (columns.headline) parts.push({ text: "  " }, ...fill(open ? [] : line, columns.headline));
  if (columns.folder) parts.push({ text: "  " }, ...fill([safe(folder, "muted")], columns.folder));
  const age: Span = { text: ` ${since.padStart(AGE)}`, tone: "muted" };
  return fit([...fill(parts, columns.total - AGE - 1), age], columns.total);
}

/** Text under a label, wrapped to the terminal. Narrow terminals put the label on a line of its own. */
function labeled(label: string, text: string, total: number, tone?: Span["tone"]): Line[] {
  const room = total - INDENT - LABEL;
  const at = room >= 20 ? INDENT + LABEL : INDENT;
  const body = wrap(plain(text), Math.max(1, total - at)).map((part) => [
    { text: " ".repeat(at) },
    { text: part, tone },
  ]);
  const head: Line = [{ text: " ".repeat(INDENT) }, { text: label, tone: "muted" }];
  if (at === INDENT) return [head, ...body];
  const [first = [], ...more] = body;
  return [[...fill(head, at), ...first.slice(1)], ...more];
}

const under = (spans: Line, total: number): Line[] =>
  spans.length ? [fit([{ text: " ".repeat(INDENT + LABEL) }, ...spans], total)] : [];

const links = (prs: Session["prs"]): Line =>
  prs.flatMap((pr, i) => [...(i ? [{ text: "  " }] : []), safe(pr.label, "link", pr.url)]);

export function sessionLines(session: Session, group: Group, place: Place): Line[] {
  const word = group.mark ? [] : [{ text: `${session.status} `, tone: "muted" as const }];
  const total = place.columns.total;
  const said = headline(session);
  const top = row(place, session.title || session.name, word, said, session.folder, rowAge(session, place.now));
  if (!place.open) return rowLines(place, top, said);
  const text = blocks(session).flatMap((b) => labeled(b.label, b.text, total, b.tone));
  const more = under([safe(facts(session, group.name, place.now), "muted")], total);
  const attach = session.attach ? labeled("Open", session.attach, total) : [];
  return [top, ...text, ...more, ...attach, ...under(links(session.prs), total)];
}

export function closedLines(session: ClosedSession, place: Place): Line[] {
  const line: Line = [{ text: "Resume: ", tone: "muted" }, safe(session.resume)];
  const mark: Line = [{ text: "◌ closed", tone: "muted" }];
  const top = row(place, session.title || "Untitled session", mark, line, session.folder, rowAge(session, place.now));
  if (!place.open) return rowLines(place, top, line);
  const where = session.resumeIn ? `run from ${session.cwd}` : "run it from the session's folder";
  const total = place.columns.total;
  const commands = session.resumeIn
    ? [...labeled("sh", session.resumeIn.posix, total), ...labeled("PowerShell", session.resumeIn.powershell, total)]
    : labeled("Resume", session.resume, total);
  return [
    top,
    ...under([safe(`closed · terminal · ${where}`, "muted")], total),
    ...commands,
    ...under(links(session.prs), total),
  ];
}
