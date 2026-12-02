// Bare `wtop`: the live view in a terminal, otherwise one listing.
import { defaultClaudeDir } from "@/core/collect.ts";
import { createFeed } from "@/core/feed.ts";
import { textLines } from "@/output/listing.ts";
import { runView } from "@/tui/app.ts";
import type { Opener } from "@/tui/open.ts";
import { openScreen } from "@/tui/terminal.ts";
import { type Environment, machine } from "./environment.ts";
import { snapshot } from "./ls.ts";
import { FILTER_OPTIONS, filterBy, parse, print, rejectExtra, terminalStyle, UsageError } from "./options.ts";

/** `opener` comes from src/cli.ts, so the live view itself never imports an action. */
export async function top(args: string[], environment: Environment = machine, opener?: Opener): Promise<void> {
  const { values, positionals } = parse(args, FILTER_OPTIONS);
  if (values.json || values.full) throw new UsageError("the live view has no JSON output. Use `wtop ls --json`.");
  rejectExtra(positionals);
  const matches = filterBy(values);
  const collect = environment.collector();
  const arrange = environment.arranger(values.config);
  if (!environment.interactive()) {
    const sessions = await snapshot(collect, matches);
    return print(textLines({ sessions, layout: await arrange(sessions) }, terminalStyle()));
  }
  const feed = createFeed(defaultClaudeDir(), collect, arrange);
  const signal = await runView({ feed, screen: openScreen(), matches, color: !process.env.NO_COLOR, opener });
  // The terminal is restored by now, so let the signal end the process as it normally would.
  if (signal) process.kill(process.pid, signal);
}
