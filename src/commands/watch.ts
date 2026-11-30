import { type Change, diffSessions } from "@/core/changes.ts";
import { createCollector, defaultClaudeDir } from "@/core/collect.ts";
import { createFeed, type Feed } from "@/core/feed.ts";
import type { Session } from "@/core/session.ts";
import { toEvent } from "@/output/json.ts";
import { paint, plain, type Style } from "@/output/text.ts";
import { FILTER_OPTIONS, filterBy, parse, print, rejectExtra, requireJsonForFull, terminalStyle } from "./options.ts";

export function changeLine({ event, session, previousStatus }: Change, style: Style): string {
  const status = event === "removed" ? "removed" : session.status;
  const was = event === "changed" && previousStatus !== session.status ? ` (was ${previousStatus})` : "";
  const cells = [
    new Date(style.now).toLocaleTimeString("en-GB"),
    paint(status.padEnd(7), session.status, style),
    session.key.slice(0, 8),
    plain(session.folder),
    `${plain(session.title || session.name)}${was}`,
  ];
  return cells.join(style.tty ? "  " : "\t");
}

/**
 * Calls `emit` for each change after the first update. With `initial`, the sessions already there are reported too.
 * Fails if the first update does, since nothing can work; later errors are reported and watching continues.
 */
export function follow(
  feed: Pick<Feed, "subscribe">,
  initial: boolean,
  emit: (changes: Change[]) => void,
): Promise<never> {
  return new Promise((_resolve, reject) => {
    let before: Session[] | undefined;
    const stop = feed.subscribe((update) => {
      if ("error" in update) {
        if (before) return console.error(`wtop: ${update.error}`);
        stop();
        return reject(new Error(update.error));
      }
      if (before || initial) emit(diffSessions(before ?? [], update.sessions));
      before = update.sessions;
    });
  });
}

export async function watch(args: string[]): Promise<void> {
  const { config: _panels, ...options } = FILTER_OPTIONS;
  const { values, positionals } = parse(args, { ...options, initial: { type: "boolean" } });
  rejectExtra(positionals);
  requireJsonForFull(values);
  const matches = filterBy(values);
  const claudeDir = defaultClaudeDir();
  const feed = createFeed(claudeDir, createCollector(claudeDir));
  await follow(feed, Boolean(values.initial), (changes) => {
    const wanted = changes.filter((change) => matches(change.session));
    if (values.json) print(wanted.map((change) => JSON.stringify(toEvent(change, Boolean(values.full)))));
    else print(wanted.map((change) => changeLine(change, terminalStyle())));
  });
}
