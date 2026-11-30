// Bare `wtop`: the live view in a terminal, otherwise one listing.
import { type Collect, createCollector, defaultClaudeDir } from "@/core/collect.ts";
import { createFeed } from "@/core/feed.ts";
import { table } from "@/output/text.ts";
import { runView } from "@/tui/app.ts";
import { openScreen } from "@/tui/terminal.ts";
import { snapshot } from "./ls.ts";
import { FILTER_OPTIONS, filterBy, parse, print, rejectExtra, terminalStyle, UsageError } from "./options.ts";

export interface Environment {
  interactive: () => boolean;
  collector: () => Collect;
}

const real: Environment = {
  interactive: () => Boolean(process.stdin.isTTY && process.stdout.isTTY && process.env.TERM !== "dumb"),
  collector: () => createCollector(defaultClaudeDir()),
};

export async function top(args: string[], environment: Environment = real): Promise<void> {
  const { values, positionals } = parse(args, FILTER_OPTIONS);
  if (values.json || values.full) throw new UsageError("the live view has no JSON output. Use `wtop ls --json`.");
  rejectExtra(positionals);
  const matches = filterBy(values);
  const collect = environment.collector();
  if (!environment.interactive()) return print(table(await snapshot(collect, matches), terminalStyle()));
  const feed = createFeed(defaultClaudeDir(), collect);
  const signal = await runView({ feed, screen: openScreen(), matches, color: !process.env.NO_COLOR });
  // The terminal is restored by now, so let the signal end the process as it normally would.
  if (signal) process.kill(process.pid, signal);
}
