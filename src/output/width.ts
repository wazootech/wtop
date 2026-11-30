// Measuring and fitting text by the columns it takes in a terminal, which is not its string length.

const segmenter = new Intl.Segmenter();
const characters = (text: string) => Array.from(segmenter.segment(text), (part) => part.segment);

export const width = (text: string) => Bun.stringWidth(text);

/** The longest start of `text`, in whole characters, that fits in `max` columns. */
function head(text: string, max: number): string {
  let out = "";
  let used = 0;
  for (const character of characters(text)) {
    used += width(character);
    if (used > max) break;
    out += character;
  }
  return out;
}

/** Fits `text` into `max` columns, marking a cut with an ellipsis. */
export function cut(text: string, max: number): string {
  if (width(text) <= max) return text;
  return max < 1 ? "" : `${head(text, max - 1)}…`;
}

export const pad = (text: string, size: number) => text + " ".repeat(Math.max(0, size - width(text)));

/** Breaks `text` into lines of at most `max` columns, between words where possible. */
export function wrap(text: string, max: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (let word of text.split(" ")) {
    if (line && width(`${line} ${word}`) <= max) {
      line += ` ${word}`;
      continue;
    }
    if (line) lines.push(line);
    // A word wider than a line is split. A single character that cannot fit at all is dropped.
    while (width(word) > max) {
      const part = head(word, max) || (characters(word)[0] ?? "");
      if (width(part) <= max) lines.push(part);
      word = word.slice(part.length);
    }
    line = word;
  }
  return line ? [...lines, line] : lines;
}
