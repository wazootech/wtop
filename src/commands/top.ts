// Bare `wtop`: the live view in a terminal, otherwise one listing.
import type { CollectClosed } from "@/core/closed.ts";
import { defaultClaudeDir } from "@/core/collect.ts";
import { createFeed } from "@/core/feed.ts";
import { textLines } from "@/output/listing.ts";
import { runView } from "@/tui/app.ts";
import type { Announcement } from "@/tui/announce.ts";
import { notification, showsOsc9 } from "@/tui/notify.ts";
import type { Opener } from "@/tui/open.ts";
import { type Environment, machine } from "./environment.ts";
import { snapshot } from "./ls.ts";
import { FILTER_OPTIONS, filterBy, parse, print, rejectExtra, terminalStyle, UsageError } from "./options.ts";

/** `opener` comes from src/cli.ts, so the live view itself never imports an action. */
export async function top(args: string[], environment: Environment = machine, opener?: Opener): Promise<void> {
  const { values, positionals } = parse(args, { ...FILTER_OPTIONS, quiet: { type: "boolean" } });
  if (values.json || values.full) throw new UsageError("the live view has no JSON output. Use `wtop ls --json`.");
  rejectExtra(positionals);
  const matches = filterBy(values);
  const collect = environment.collector();
  const arrange = environment.arranger(values.config);
  if (!environment.interactive()) {
    const sessions = await snapshot(collect, matches);
    return print(textLines({ sessions, layout: await arrange(sessions) }, terminalStyle()));
  }
  // Closed sessions have no status, so --status leaves them out. --folder applies, as in `wtop ls --closed`.
  const collectClosed = environment.closedCollector();
  const closed: CollectClosed | undefined = values.status
    ? undefined
    : async (owners, since) =>
        (await collectClosed(owners, since)).filter((s) => !values.folder || s.folder === values.folder);
  const feed = createFeed(defaultClaudeDir(), collect, arrange, closed);
  const osc9 = showsOsc9(process.env);
  const notify = values.quiet ? undefined : (a: Announcement) => void process.stdout.write(notification(a, osc9));
  await runView({ feed, matches, color: !process.env.NO_COLOR, opener, notify });
}
