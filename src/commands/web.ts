import { createCollector, defaultClaudeDir } from "@/core/collect.ts";
import { createFeed } from "@/core/feed.ts";
import { serve } from "@/web/server.ts";
import { parse, rejectExtra, UsageError } from "./options.ts";

export const DEFAULT_PORT = 4747;

export async function web(args: string[]): Promise<void> {
  const { values, positionals } = parse(args, { port: { type: "string" } });
  rejectExtra(positionals);
  const port = Number(values.port ?? DEFAULT_PORT);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new UsageError(`invalid port "${values.port}"`);
  const claudeDir = defaultClaudeDir();
  const server = serve(createFeed(claudeDir, createCollector(claudeDir)), port);
  console.error(`wazootop web view: http://127.0.0.1:${server.port}`);
}
