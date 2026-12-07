// What commands take from the machine they run on, so tests can stand in for it.
import { type Arrange, createArranger } from "@/core/arrange.ts";
import { type CollectClosed, createClosedCollector } from "@/core/closed.ts";
import { type Collect, createCollector, defaultClaudeDir } from "@/core/collect.ts";
import { configLocation } from "@/core/config.ts";
import type { App } from "@/tui/app.ts";

export interface Environment {
  interactive: () => boolean;
  collector: () => Collect;
  /** `config` is the value of `--config`, if given. */
  arranger: (config?: string) => Arrange;
  closedCollector: () => CollectClosed;
  /** Runs the live view. Tests stand in for it to see what the view is given. */
  view?: (app: App) => Promise<void>;
}

export const machine: Environment = {
  interactive: () => Boolean(process.stdin.isTTY && process.stdout.isTTY && process.env.TERM !== "dumb"),
  collector: () => createCollector(defaultClaudeDir()),
  arranger: (config) => createArranger(configLocation(config)),
  closedCollector: () => createClosedCollector(defaultClaudeDir()),
};
