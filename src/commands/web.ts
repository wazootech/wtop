import { orDefault } from "@/core/arrange.ts";
import { type CollectClosed, withoutText } from "@/core/closed.ts";
import { defaultClaudeDir } from "@/core/collect.ts";
import { createFeed } from "@/core/feed.ts";
import { serve } from "@/web/server.ts";
import { machine } from "./environment.ts";
import { parse, rejectExtra, UsageError } from "./options.ts";

export const DEFAULT_PORT = 4747;

export async function web(args: string[]): Promise<void> {
  const { values, positionals } = parse(args, { port: { type: "string" }, config: { type: "string" } });
  rejectExtra(positionals);
  const port = Number(values.port ?? DEFAULT_PORT);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new UsageError(`invalid port "${values.port}"`);
  const claudeDir = defaultClaudeDir();
  const arrange = orDefault(machine.arranger(values.config));
  const collectClosed = machine.closedCollector();
  const closed: CollectClosed = async (owners, since) => (await collectClosed(owners, since)).map(withoutText);
  const feed = createFeed(claudeDir, machine.collector(), arrange, closed);
  const server = serve(feed, port);
  console.error(`wtop web view: http://127.0.0.1:${server.port}`);
}
