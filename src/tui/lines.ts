// What the live view draws: lines of styled pieces. Only src/tui/draw.ts turns them into terminal output.
import { plain } from "@/output/text.ts";
import { cut, width } from "@/output/width.ts";

/** How a piece of text is drawn. Status tones follow the web view's colors. */
export type Tone = "plain" | "muted" | "strong" | "heading" | "needs" | "working" | "error" | "link";

export interface Span {
  text: string;
  tone?: Tone;
  /** A URL the text opens, in terminals that support links. */
  link?: string;
}

export type Line = Span[];

/** A piece of conversation or file text, with anything that could control the terminal taken out. */
export const safe = (text: string, tone?: Tone, link?: string): Span => ({ text: plain(text), tone, link });

export const lineWidth = (line: Line) => line.reduce((sum, span) => sum + width(span.text), 0);

export const lineText = (line: Line) => line.map((span) => span.text).join("");

/** Cuts a line to `columns`, keeping characters whole and ending in an ellipsis when anything was cut. */
export function fit(line: Line, columns: number): Line {
  if (lineWidth(line) <= columns) return line;
  const out: Line = [];
  let room = columns;
  for (const span of line) {
    const size = width(span.text);
    if (size < room) {
      out.push(span);
      room -= size;
      continue;
    }
    const text = cut(`${span.text}${size === room ? " " : ""}`, room);
    if (text) out.push({ ...span, text });
    break;
  }
  return out;
}

/** A line padded with spaces to exactly `size` columns, or cut to it. */
export function fill(line: Line, size: number): Line {
  const fitted = fit(line, size);
  const gap = size - lineWidth(fitted);
  return gap > 0 ? [...fitted, { text: " ".repeat(gap) }] : fitted;
}
