// The session rows of the live view, fitted to the terminal width.
import type { Session } from "@/core/session.ts";
import { age, FOLDER_LIMIT, paint, plain, type Style } from "@/output/text.ts";
import { cut, pad, width } from "@/output/width.ts";

const MARKER = 2;
const ID = 10; // eight characters and a gap
const FIXED = MARKER + 7 + 2 + 4 + 2; // marker, status, age
const TITLE_WANTED = 24;
const FOLDER_MIN = 6;

export const MIN_COLUMNS = FIXED + 10;

export interface Columns {
  total: number;
  id: boolean;
  /** Width of the folder column, or 0 to leave it out. */
  folder: number;
}

/** Narrow terminals first shrink the folder, then drop the id, then drop the folder. */
export function fitColumns(total: number, sessions: Session[]): Columns {
  const longest = Math.max(FOLDER_MIN, ...sessions.map((session) => width(plain(session.folder))));
  const room = total - FIXED - ID - 2 - TITLE_WANTED;
  const folder = Math.max(FOLDER_MIN, Math.min(longest, FOLDER_LIMIT, room));
  if (total - FIXED - ID - folder - 2 >= TITLE_WANTED) return { total, id: true, folder };
  if (total - FIXED - folder - 2 >= TITLE_WANTED) return { total, id: false, folder };
  return { total, id: false, folder: 0 };
}

const used = ({ id, folder }: Columns) => FIXED + (id ? ID : 0) + (folder ? folder + 2 : 0);

export function headings(columns: Columns): string {
  const id = columns.id ? `${pad("ID", 8)}  ` : "";
  const folder = columns.folder ? `${pad("FOLDER", columns.folder)}  ` : "";
  return cut(`${" ".repeat(MARKER)}${id}STATUS    AGE  ${folder}TITLE`, columns.total);
}

export function row(session: Session, selected: boolean, columns: Columns, style: Style): string {
  const since = session.status === "needs" ? session.waitingSince : session.lastActivity;
  const id = columns.id ? `${pad(cut(plain(session.key).slice(0, 8), 8), 8)}  ` : "";
  const status = paint(session.status.padEnd(7), session.status, style);
  const size = columns.folder;
  const folder = size ? `${pad(cut(plain(session.folder), size), size)}  ` : "";
  const title = cut(plain(session.title || session.name), columns.total - used(columns));
  const strong = selected && style.color ? `\u001b[1m${title}\u001b[0m` : title;
  return `${selected ? "> " : "  "}${id}${status}  ${age(since, style.now).padStart(4)}  ${folder}${strong}`;
}
