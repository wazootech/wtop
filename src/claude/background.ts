// What `claude --resume <id> --bg` prints. It is not a documented format, so a copy is recognized two ways.
//
// Seen with Claude Code 2.1.333: continuing prints `backgrounded · <first 8 of the id>`, sometimes with a note such as
// `note: woke session <id> with its saved options`. A copy prints `backgrounded · <new id>` and
// `note: session <id> is already running in the background, so this started a copy as <new id>`.

/**
 * Why the output shows that Claude Code started a copy instead of continuing `sessionId`: its note, or the different
 * id it backgrounded. Undefined when it continued the session, or printed neither.
 */
export function copyNote(output: string, sessionId: string): string | undefined {
  const lines = output.split(/\r?\n/).map((line) => line.trim());
  const note = lines.find((line) => /^note:.*\bcopy\b/i.test(line));
  if (note) return note;
  const started = lines.map((line) => /^backgrounded\s*·\s*([0-9a-f]+)/i.exec(line)?.[1]).find(Boolean);
  const short = sessionId.slice(0, started?.length ?? 0).toLowerCase();
  return started && started.toLowerCase() !== short ? `it started the session as ${started}` : undefined;
}
